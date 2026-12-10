use super::{AccountError, AccountResult};
use argon2::{
    Algorithm, Argon2, Params, PasswordHash, PasswordHasher, PasswordVerifier, Version,
    password_hash::SaltString,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use std::{
    sync::{Arc, LazyLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::sync::Semaphore;

static HASH_SLOTS: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(2)));
static DUMMY: LazyLock<String> =
    LazyLock::new(|| hash_sync("dummy-verification-password").expect("Argon2 configuration"));
pub fn warmup() {
    LazyLock::force(&DUMMY);
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub fn random_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("operating-system random source");
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn digest(value: &str) -> Vec<u8> {
    Sha256::digest(value.as_bytes()).to_vec()
}

pub fn token_valid(value: &str) -> bool {
    value.len() == 43 && URL_SAFE_NO_PAD.decode(value).is_ok_and(|v| v.len() == 32)
}

pub fn account(value: &str) -> Option<String> {
    let value = value.trim();
    (value.len() >= 4
        && value.len() <= 24
        && value.as_bytes()[0].is_ascii_alphabetic()
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_'))
    .then(|| value.to_owned())
}

pub fn password_valid(value: &str) -> bool {
    (8..=64).contains(&value.chars().count())
}

static WEAK_PASSWORDS: &[&str] = &[
    "12345678",
    "123456789",
    "1234567890",
    "87654321",
    "00000000",
    "11111111",
    "66666666",
    "88888888",
    "password",
    "password1",
    "password123",
    "qwerty123",
    "qwertyui",
    "qwertyuiop",
    "abc12345",
    "abcd1234",
    "1q2w3e4r",
    "1qaz2wsx",
    "a1234567",
    "zxcvbnm1",
    "admin123",
    "admin1234",
    "iloveyou",
    "welcome1",
    "letmein1",
    "youzhihui",
    "youzhihui123",
];

pub fn validate_new_password(password: &str, account: Option<&str>) -> AccountResult<()> {
    if !password_valid(password) {
        return Err(AccountError::validation(
            "password",
            "密码为 8～64 个字符，不自动去除空格",
        ));
    }
    if password.trim().is_empty() {
        return Err(AccountError::validation("password", "密码不能为纯空格"));
    }
    let mut chars = password.chars();
    if let Some(first) = chars.next()
        && chars.all(|c| c == first)
    {
        return Err(AccountError::validation("password", "密码不能为全相同字符"));
    }
    let mut has_upper = false;
    let mut has_lower = false;
    let mut has_digit = false;
    let mut has_other = false;
    for ch in password.chars() {
        if ch.is_ascii_uppercase() {
            has_upper = true;
        } else if ch.is_ascii_lowercase() {
            has_lower = true;
        } else if ch.is_ascii_digit() {
            has_digit = true;
        } else if !ch.is_whitespace() {
            has_other = true;
        }
    }
    let classes = [has_upper, has_lower, has_digit, has_other]
        .into_iter()
        .filter(|&v| v)
        .count();
    if classes < 2 {
        return Err(AccountError::validation(
            "password",
            "密码需至少包含大写字母、小写字母、数字、符号中的两类",
        ));
    }
    let lower = password.to_ascii_lowercase();
    let trimmed_lower = password.trim().to_ascii_lowercase();
    if WEAK_PASSWORDS
        .iter()
        .any(|w| lower == *w || trimmed_lower == *w)
    {
        return Err(AccountError::validation(
            "password",
            "密码过于简单或为常见弱口令，请更换更复杂的密码",
        ));
    }
    if let Some(acct) = account {
        let acct_lower = acct.trim().to_ascii_lowercase();
        if !acct_lower.is_empty()
            && (lower == acct_lower
                || lower.contains(&acct_lower)
                || (lower.len() >= 4 && acct_lower.contains(&lower)))
        {
            return Err(AccountError::validation(
                "password",
                "密码不能与账号相同或高度重合",
            ));
        }
    }
    Ok(())
}

pub struct CaptchaChallenge {
    pub answer: String,
    pub svg: String,
}

pub fn generate_captcha() -> CaptchaChallenge {
    let mut buf = [0u8; 24];
    getrandom::fill(&mut buf).expect("operating-system random source");
    let op = buf[0] % 3;
    let (expr, answer) = match op {
        0 => {
            let a = (buf[1] % 19) as i32 + 2;
            let b = (buf[2] % 19) as i32 + 2;
            (format!("{a}+{b}=?"), (a + b).to_string())
        }
        1 => {
            let a = (buf[1] % 20) as i32 + 10;
            let b = (buf[2] % (a as u8 - 1)) as i32 + 1;
            (format!("{a}-{b}=?"), (a - b).to_string())
        }
        _ => {
            let a = (buf[1] % 8) as i32 + 2;
            let b = (buf[2] % 8) as i32 + 2;
            (format!("{a}×{b}=?"), (a * b).to_string())
        }
    };

    let colors = ["#1f3a5f", "#8c2d19", "#2c5e3b", "#4a2c6b", "#7a4b12"];
    let mut svg = String::from(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="156" height="44" viewBox="0 0 156 44" role="img" aria-label="算术验证码"><rect width="156" height="44" rx="3" fill="#faf7f2" stroke="#d8cfc2"/>"##,
    );

    // Subtle noise lines
    for i in 0..4 {
        let idx = 3 + i * 3;
        let x1 = (buf[idx] % 40) as i32;
        let y1 = (buf[idx + 1] % 40) as i32 + 2;
        let x2 = 110 + (buf[idx + 2] % 45) as i32;
        let y2 = (buf[(idx + 3) % 24] % 40) as i32 + 2;
        let color = colors[(buf[idx] as usize) % colors.len()];
        svg.push_str(&format!(
            r#"<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-opacity="0.22" stroke-width="1.2"/>"#
        ));
    }

    // Subtle noise dots
    for i in 0..10 {
        let cx = ((buf[(5 + i) % 24] as i32 * 13 + i as i32 * 17) % 146) + 5;
        let cy = ((buf[(9 + i) % 24] as i32 * 7 + i as i32 * 11) % 36) + 4;
        let color = colors[(buf[(3 + i) % 24] as usize) % colors.len()];
        svg.push_str(&format!(
            r#"<circle cx="{cx}" cy="{cy}" r="1.2" fill="{color}" fill-opacity="0.28"/>"#
        ));
    }

    let chars: Vec<char> = expr.chars().collect();
    let step = 136 / (chars.len().max(1) as i32);
    for (i, ch) in chars.iter().enumerate() {
        let x = 12 + (i as i32) * step + ((buf[(12 + i) % 24] % 5) as i32 - 2);
        let y = 29 + ((buf[(16 + i) % 24] % 7) as i32 - 3);
        let rot = (buf[(8 + i) % 24] % 19) as i32 - 9;
        let color = colors[(buf[(4 + i) % 24] as usize) % colors.len()];
        svg.push_str(&format!(
            r#"<text x="{x}" y="{y}" fill="{color}" font-family="monospace,sans-serif" font-size="21" font-weight="700" transform="rotate({rot} {x} {y})">{ch}</text>"#
        ));
    }
    svg.push_str("</svg>");
    CaptchaChallenge { answer, svg }
}

fn argon() -> Argon2<'static> {
    Argon2::new(
        Algorithm::Argon2id,
        Version::V0x13,
        Params::new(19456, 2, 1, None).expect("Argon2 parameters"),
    )
}

fn hash_sync(password: &str) -> Result<String, String> {
    let token = random_token();
    let salt = SaltString::encode_b64(&digest(&token)[..16]).map_err(|_| "salt")?;
    argon()
        .hash_password(password.as_bytes(), &salt)
        .map(|v| v.to_string())
        .map_err(|_| "hash".into())
}

pub async fn hash_password(password: String) -> AccountResult<String> {
    if !password_valid(&password) {
        return Err(AccountError::validation(
            "password",
            "密码为 8～64 个字符，不自动去除空格",
        ));
    }
    let permit = HASH_SLOTS
        .clone()
        .try_acquire_owned()
        .map_err(|_| AccountError::busy())?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        hash_sync(&password)
    })
    .await
    .map_err(|_| AccountError::unavailable())?
    .map_err(|_| AccountError::unavailable())
}

pub async fn verify_password(password: String, hash: Option<String>) -> AccountResult<bool> {
    let permit = HASH_SLOTS
        .clone()
        .try_acquire_owned()
        .map_err(|_| AccountError::busy())?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let encoded = hash.as_deref().unwrap_or(&DUMMY);
        PasswordHash::new(encoded)
            .ok()
            .is_some_and(|v| argon().verify_password(password.as_bytes(), &v).is_ok())
    })
    .await
    .map_err(|_| AccountError::unavailable())
}

fn csrf_message(context: &str, payload: &str) -> String {
    format!("{}:{context}:{}:{payload}", context.len(), payload.len())
}

pub fn csrf_token(secret: &str, context: &str) -> String {
    let payload = format!("{}.{}", now() + 3600, random_token());
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC key");
    mac.update(csrf_message(context, &payload).as_bytes());
    format!(
        "{payload}.{}",
        URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
    )
}

pub fn csrf_valid(secret: &str, context: &str, token: &str) -> bool {
    if token.len() > 200 {
        return false;
    }
    let Some((payload, signature)) = token.rsplit_once('.') else {
        return false;
    };
    let Some((expiry, nonce)) = payload.split_once('.') else {
        return false;
    };
    if !token_valid(nonce)
        || !expiry
            .parse::<u64>()
            .is_ok_and(|v| v >= now() && v <= now() + 3600)
    {
        return false;
    }
    let Ok(signature) = URL_SAFE_NO_PAD.decode(signature) else {
        return false;
    };
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC key");
    mac.update(csrf_message(context, payload).as_bytes());
    mac.verify_slice(&signature).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalization_and_password_edges() {
        assert_eq!(account(" AbC_12 "), Some("AbC_12".into()));
        assert_ne!(account("TestUser001"), account("testuser001"));
        for invalid in ["1abc", "abc", "邮abc", "abc-def", &"a".repeat(25)] {
            assert!(account(invalid).is_none());
        }
        assert!(password_valid(&"邮".repeat(64)));
        assert!(!password_valid(&"邮".repeat(65)));
        assert!(password_valid("        "));
    }
    #[test]
    fn csrf_requires_signature_context_and_expiry() {
        let token = csrf_token("test-secret", "session-one");
        assert!(csrf_valid("test-secret", "session-one", &token));
        assert!(!csrf_valid("other-secret", "session-one", &token));
        assert!(!csrf_valid("test-secret", "session-two", &token));
        assert!(!csrf_valid(
            "test-secret",
            "session-one",
            &token.replace('.', "x")
        ));
        assert!(!csrf_valid(
            "test-secret",
            "session-one",
            "0.expired.signature"
        ));
    }
    #[tokio::test]
    async fn hashes_are_salted_and_password_spaces_preserved() {
        let a = hash_password(" password ".into()).await.unwrap();
        let b = hash_password(" password ".into()).await.unwrap();
        assert_ne!(a, b);
        assert!(a.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"));
        assert!(
            verify_password(" password ".into(), Some(a.clone()))
                .await
                .unwrap()
        );
        assert!(!verify_password("password".into(), Some(a)).await.unwrap());
    }
    #[test]
    fn new_password_strength_rules_enforced() {
        assert!(validate_new_password("        ", None).is_err());
        assert!(validate_new_password("11111111", None).is_err());
        assert!(validate_new_password("abcdefgh", None).is_err());
        assert!(validate_new_password("12345678", None).is_err());
        assert!(validate_new_password("qwerty123", None).is_err());
        assert!(validate_new_password("Alice2026!", Some("Alice2026")).is_err());
        assert!(validate_new_password("alice2026", Some("Alice2026")).is_err());
        assert!(validate_new_password("Campus#2026", Some("Alice2026")).is_ok());
        assert!(validate_new_password("Abcdefg1", Some("OtherUser")).is_ok());
    }
    #[test]
    fn captcha_generates_valid_svg_and_numeric_answer() {
        let c = generate_captcha();
        assert!(c.svg.starts_with("<svg "));
        assert!(c.svg.ends_with("</svg>"));
        assert!(c.answer.parse::<i32>().is_ok());
    }
}
