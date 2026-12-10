use crate::{AppState, accounts::AccountError, accounts::AccountResult};
use sha2::{Digest, Sha256};
use sqlx::MySqlPool;
use std::{
    collections::{HashMap, VecDeque},
    path::Path,
    sync::OnceLock,
};

const EMBEDDED_HIGH_RISK: &str = include_str!("../../../auto-moderation/wordlists/high_risk.txt");
const EMBEDDED_SPAM_ADS: &str = include_str!("../../../auto-moderation/wordlists/spam_ads.txt");

static ENGINE: OnceLock<ModerationEngine> = OnceLock::new();

#[derive(Default)]
struct AcNode {
    next: HashMap<u8, usize>,
    fail: usize,
    matched: bool,
}

pub struct AhoCorasick {
    nodes: Vec<AcNode>,
}

impl AhoCorasick {
    pub fn build<I, S>(patterns: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut nodes = vec![AcNode::default()];
        for raw in patterns {
            let pat = normalize_text(raw.as_ref());
            if pat.is_empty() {
                continue;
            }
            let mut cur = 0;
            for &b in pat.as_bytes() {
                let next_idx = if let Some(&idx) = nodes[cur].next.get(&b) {
                    idx
                } else {
                    let idx = nodes.len();
                    nodes.push(AcNode::default());
                    nodes[cur].next.insert(b, idx);
                    idx
                };
                cur = next_idx;
            }
            nodes[cur].matched = true;
        }

        let mut queue = VecDeque::new();
        let root_edges: Vec<(u8, usize)> = nodes[0].next.iter().map(|(&b, &idx)| (b, idx)).collect();
        for (_, child) in root_edges {
            nodes[child].fail = 0;
            queue.push_back(child);
        }

        while let Some(u) = queue.pop_front() {
            let edges: Vec<(u8, usize)> = nodes[u].next.iter().map(|(&b, &idx)| (b, idx)).collect();
            for (b, v) in edges {
                let mut f = nodes[u].fail;
                while f != 0 && !nodes[f].next.contains_key(&b) {
                    f = nodes[f].fail;
                }
                let fail_state = nodes[f].next.get(&b).copied().unwrap_or(0);
                nodes[v].fail = fail_state;
                if nodes[fail_state].matched {
                    nodes[v].matched = true;
                }
                queue.push_back(v);
            }
        }

        Self { nodes }
    }

    pub fn is_match(&self, normalized_text: &str) -> bool {
        if self.nodes.len() <= 1 || normalized_text.is_empty() {
            return false;
        }
        let mut state = 0;
        for &b in normalized_text.as_bytes() {
            while state != 0 && !self.nodes[state].next.contains_key(&b) {
                state = self.nodes[state].fail;
            }
            state = self.nodes[state].next.get(&b).copied().unwrap_or(0);
            if self.nodes[state].matched {
                return true;
            }
        }
        false
    }
}

pub struct ModerationEngine {
    matcher: AhoCorasick,
}

impl ModerationEngine {
    fn from_sources(sources: &[&str]) -> Self {
        let mut patterns = Vec::new();
        for src in sources {
            for line in src.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                patterns.push(trimmed.to_string());
            }
        }
        Self {
            matcher: AhoCorasick::build(patterns),
        }
    }

    fn load() -> Self {
        if let Ok(dir) = std::env::var("MODERATION_WORDLIST_DIR") {
            let dir_path = Path::new(&dir);
            if dir_path.is_dir()
                && let Ok(entries) = std::fs::read_dir(dir_path)
            {
                let mut contents = Vec::new();
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().and_then(|e| e.to_str()) == Some("txt")
                        && let Ok(text) = std::fs::read_to_string(&path)
                    {
                        contents.push(text);
                    }
                }
                if !contents.is_empty() {
                    let refs: Vec<&str> = contents.iter().map(String::as_str).collect();
                    return Self::from_sources(&refs);
                }
            }
        }
        Self::from_sources(&[EMBEDDED_HIGH_RISK, EMBEDDED_SPAM_ADS])
    }

    pub fn global() -> &'static Self {
        ENGINE.get_or_init(Self::load)
    }

    pub fn contains_prohibited(&self, text: &str) -> bool {
        let normalized = normalize_text(text);
        self.matcher.is_match(&normalized)
    }
}

fn is_zero_width(ch: char) -> bool {
    matches!(
        ch,
        '\u{00AD}'
            | '\u{200B}'
            | '\u{200C}'
            | '\u{200D}'
            | '\u{200E}'
            | '\u{200F}'
            | '\u{2060}'
            | '\u{FEFF}'
    )
}

fn is_ignored_separator(ch: char) -> bool {
    ch.is_whitespace()
        || matches!(
            ch,
            '-' | '_'
                | '*'
                | '|'
                | '~'
                | '·'
                | '—'
                | '•'
                | ','
                | '，'
                | '。'
                | '、'
                | '：'
                | ':'
                | ';'
                | '；'
                | '\''
                | '"'
                | '`'
                | '('
                | ')'
                | '（'
                | '）'
                | '['
                | ']'
                | '【'
                | '】'
                | '!'
                | '！'
                | '?'
                | '？'
        )
}

/// Normalize text by converting full-width ASCII to half-width, lowercasing ASCII,
/// and stripping zero-width characters, whitespace, and common obfuscation separators.
pub fn normalize_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for raw in input.chars() {
        let ch = match raw {
            '\u{3000}' => ' ',
            '\u{FF01}'..='\u{FF5E}' => {
                char::from_u32((raw as u32) - 0xFEE0).unwrap_or(raw)
            }
            _ => raw,
        };
        if is_zero_width(ch) || is_ignored_separator(ch) {
            continue;
        }
        out.push(ch.to_ascii_lowercase());
    }
    out
}

/// Stage 1: Synchronous pre-publish prohibited-word check.
pub fn check_text(field: &'static str, text: &str) -> AccountResult<()> {
    if ModerationEngine::global().contains_prohibited(text) {
        return Err(AccountError::validation(
            field,
            "内容包含违禁或外部引流信息，请修改后再提交",
        ));
    }
    Ok(())
}

pub fn check_fields(fields: &[(&'static str, &str)]) -> AccountResult<()> {
    for &(field, text) in fields {
        check_text(field, text)?;
    }
    Ok(())
}

static RESERVED_IDENTITY_WORDS: &[&str] = &[
    "admin",
    "administrator",
    "root",
    "moderator",
    "system",
    "official",
    "管理员",
    "超管",
    "超级管理员",
    "版主",
    "系统通知",
    "系统消息",
    "官方",
    "官方客服",
    "客服",
    "站长",
];

pub fn check_account_or_nickname(text: &str) -> Result<(), &'static str> {
    let normalized = normalize_text(text);
    if RESERVED_IDENTITY_WORDS
        .iter()
        .any(|w| normalized.contains(&normalize_text(w)))
    {
        return Err("账号或昵称包含系统保留词，请更换");
    }
    if ModerationEngine::global().contains_prohibited(text) {
        return Err("内容包含违禁或敏感词汇，请修改后重试");
    }
    Ok(())
}

pub fn check_bio_or_content(text: &str) -> Result<(), &'static str> {
    if ModerationEngine::global().contains_prohibited(text) {
        return Err("内容包含违禁或外部引流信息，请修改后重试");
    }
    Ok(())
}

fn rate_limit_rule(account_age_secs: i64, scope: &str) -> (i64, i64) {
    let is_new = account_age_secs < 86_400; // < 1 day
    let is_junior = account_age_secs < 7 * 86_400; // < 7 days
    match (scope, is_new, is_junior) {
        ("post" | "goods", true, _) => (2, 600),
        ("post" | "goods", false, true) => (5, 600),
        ("post" | "goods", false, false) => (10, 600),
        ("comment", true, _) => (5, 300),
        ("comment", false, true) => (15, 300),
        ("comment", false, false) => (30, 300),
        ("message", true, _) => (20, 60),
        ("message", false, _) => (60, 60),
        _ => (20, 300),
    }
}

async fn account_age_seconds(pool: &MySqlPool, user_id: u64) -> i64 {
    sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE(TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP(6)), 0) FROM users WHERE id=?",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .unwrap_or(0)
}

/// Stage 3: Duplicate-content deduplication (300s TTL in Redis) + tiered rate limit.
pub async fn enforce_spam_guard(
    app: &AppState,
    user_id: u64,
    scope: &str,
    dedup_text: &str,
) -> AccountResult<()> {
    let mut conn = match app.redis.get_multiplexed_async_connection().await {
        Ok(c) => c,
        Err(_) => {
            tracing::warn!("redis unavailable for spam guard; skipping");
            return Ok(());
        }
    };

    // 1. Tiered rate limit by account age
    let age_secs = account_age_seconds(&app.pool, user_id).await;
    let (limit, window_secs) = rate_limit_rule(age_secs, scope);
    let rl_key = format!("moderation:rl:{scope}:{user_id}");
    let rl_result: Result<i64, _> = redis::cmd("EVAL")
        .arg("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],tonumber(ARGV[1])) end; return n")
        .arg(1)
        .arg(&rl_key)
        .arg(window_secs)
        .query_async(&mut conn)
        .await;
    match rl_result {
        Ok(count) if count > limit => {
            return Err(AccountError::rate(window_secs as u64));
        }
        Err(_) => {
            tracing::warn!("redis rate limit check failed; skipping");
        }
        _ => {}
    }

    // 2. Duplicate content deduplication (300s TTL)
    let normalized = normalize_text(dedup_text);
    if !normalized.is_empty() {
        let mut hasher = Sha256::new();
        hasher.update(normalized.as_bytes());
        let digest = hasher.finalize();
        let mut hex = String::with_capacity(64);
        for b in digest {
            use std::fmt::Write;
            let _ = write!(&mut hex, "{b:02x}");
        }
        let dedup_key = format!("moderation:dedup:{scope}:{user_id}:{hex}");
        let set_res: Result<Option<String>, _> = redis::cmd("SET")
            .arg(&dedup_key)
            .arg("1")
            .arg("EX")
            .arg(300)
            .arg("NX")
            .query_async(&mut conn)
            .await;
        match set_res {
            Ok(None) => return Err(AccountError::rate(300)),
            Err(_) => {
                tracing::warn!("redis dedup check failed; skipping");
            }
            Ok(Some(_)) => {}
        }
    }

    Ok(())
}

/// Check if a user currently has active anti-spam rate-limit or dedup keys in Redis.
pub async fn is_user_muted(app: &AppState, user_id: u64) -> bool {
    let Ok(mut conn) = app.redis.get_multiplexed_async_connection().await else {
        return false;
    };
    let rl_keys: Vec<String> = ["post", "goods", "comment", "message"]
        .into_iter()
        .map(|scope| format!("moderation:rl:{scope}:{user_id}"))
        .collect();
    for key in &rl_keys {
        if let Ok(exists) = redis::cmd("EXISTS").arg(key).query_async::<i64>(&mut conn).await
            && exists > 0
        {
            return true;
        }
    }
    let pattern = format!("moderation:dedup:*:{user_id}:*");
    if let Ok((_, keys)) = redis::cmd("SCAN")
        .arg(0)
        .arg("MATCH")
        .arg(&pattern)
        .arg("COUNT")
        .arg(50)
        .query_async::<(u64, Vec<String>)>(&mut conn)
        .await
        && !keys.is_empty()
    {
        return true;
    }
    false
}

/// Clear all anti-spam rate-limit and dedup keys for a user in Redis.
pub async fn clear_user_mute(app: &AppState, user_id: u64) -> AccountResult<usize> {
    let mut conn = app
        .redis
        .get_multiplexed_async_connection()
        .await
        .map_err(|_| AccountError::unavailable())?;
    let mut keys: Vec<String> = ["post", "goods", "comment", "message"]
        .into_iter()
        .map(|scope| format!("moderation:rl:{scope}:{user_id}"))
        .collect();
    let mut cursor: u64 = 0;
    let pattern = format!("moderation:dedup:*:{user_id}:*");
    loop {
        let (next, batch): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(100)
            .query_async(&mut conn)
            .await
            .map_err(|_| AccountError::unavailable())?;
        keys.extend(batch);
        if next == 0 {
            break;
        }
        cursor = next;
    }
    if keys.is_empty() {
        return Ok(0);
    }
    let deleted: usize = redis::cmd("DEL")
        .arg(&keys)
        .query_async(&mut conn)
        .await
        .map_err(|_| AccountError::unavailable())?;
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_obfuscated_text() {
        assert_eq!(normalize_text("加　Ｖ\u{200B}详-谈"), "加v详谈");
        assert_eq!(normalize_text("兼职 刷-单_日*结"), "兼职刷单日结");
        assert_eq!(normalize_text("Ｔ．ＭＥ／abc"), "t.me/abc");
    }

    #[test]
    fn detects_obfuscated_prohibited_words() {
        let engine = ModerationEngine::from_sources(&[EMBEDDED_HIGH_RISK, EMBEDDED_SPAM_ADS]);
        assert!(engine.contains_prohibited("欢迎加 微 信 详 谈"));
        assert!(engine.contains_prohibited("兼职\u{200B}刷-单，日结"));
        assert!(engine.contains_prohibited("免费领取福利！！！"));
        assert!(!engine.contains_prohibited("出一台九成新 iPad Air，沙河校区面交"));
        assert!(!engine.contains_prohibited("请问高等数学期末复习资料哪里找？"));
    }

    #[test]
    fn tiered_rate_limits_scale_with_account_age() {
        assert_eq!(rate_limit_rule(3600, "post"), (2, 600));
        assert_eq!(rate_limit_rule(3 * 86_400, "post"), (5, 600));
        assert_eq!(rate_limit_rule(30 * 86_400, "post"), (10, 600));
        assert_eq!(rate_limit_rule(3600, "comment"), (5, 300));
    }
}
