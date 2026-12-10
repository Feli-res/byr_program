CREATE TABLE content_moderation_jobs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  target_type ENUM('post','comment','goods') NOT NULL,
  target_id BIGINT UNSIGNED NOT NULL,
  target_version INT UNSIGNED NOT NULL DEFAULT 1,
  author_id BIGINT UNSIGNED NOT NULL,
  state ENUM('pending','running','completed','failed','skipped','unknown') NOT NULL DEFAULT 'pending',
  decision ENUM('safe','suspect','violation') NULL,
  confidence TINYINT UNSIGNED NULL,
  result JSON NULL,
  started_at DATETIME(6) NULL,
  finished_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_mod_job_target(target_type,target_id,target_version),
  KEY ix_mod_job_state(state,id),
  FOREIGN KEY(author_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
