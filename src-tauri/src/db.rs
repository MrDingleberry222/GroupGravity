use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum DatabaseError {
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("An account with that email already exists")]
    DuplicateAccount,
    #[error("Email or password is incorrect")]
    InvalidCredentials,
    #[error("Database error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("Password security error")]
    Password,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: Uuid,
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: Uuid,
    pub name: String,
    pub category: String,
    pub member_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: Uuid,
    pub group_id: Uuid,
    pub sender_id: Uuid,
    pub sender_name: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreferenceInput {
    pub budget_min: f64,
    pub budget_max: f64,
    pub available_slots: Vec<String>,
    pub travel_limit_miles: f64,
    pub deal_breakers: Vec<String>,
    pub activity_preferences: Vec<String>,
    pub food_preferences: Vec<String>,
    pub willingness_to_compromise: f64,
}

pub struct Database {
    connection: Connection,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, DatabaseError> {
        let connection = Connection::open(path)?;
        connection.execute_batch(
            r#"
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS profiles (
                user_id TEXT PRIMARY KEY,
                interests TEXT NOT NULL DEFAULT '[]',
                location_shared INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS groups (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                owner_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS group_memberships (
                group_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                role TEXT NOT NULL,
                joined_at TEXT NOT NULL,
                PRIMARY KEY(group_id, user_id),
                FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS invitations (
                id TEXT PRIMARY KEY,
                group_id TEXT NOT NULL,
                email TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS private_preferences (
                id TEXT PRIMARY KEY,
                group_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                budget_min REAL,
                budget_max REAL,
                available_slots TEXT NOT NULL,
                travel_limit_miles REAL,
                deal_breakers TEXT NOT NULL,
                activity_preferences TEXT NOT NULL,
                food_preferences TEXT NOT NULL,
                willingness_to_compromise REAL,
                updated_at TEXT NOT NULL,
                UNIQUE(group_id, user_id),
                FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS plans (
                id TEXT PRIMARY KEY,
                group_id TEXT NOT NULL,
                name TEXT NOT NULL,
                location TEXT,
                cost_per_person REAL,
                time_slot TEXT,
                distance_miles REAL,
                traits TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS compatibility_results (
                id TEXT PRIMARY KEY,
                plan_id TEXT NOT NULL,
                score REAL,
                compatible INTEGER NOT NULL,
                result_json TEXT NOT NULL,
                calculated_at TEXT NOT NULL,
                FOREIGN KEY(plan_id) REFERENCES plans(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS decisions (
                id TEXT PRIMARY KEY,
                plan_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                decision TEXT NOT NULL,
                decided_at TEXT NOT NULL,
                FOREIGN KEY(plan_id) REFERENCES plans(id) ON DELETE CASCADE,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS group_messages (
                id TEXT PRIMARY KEY,
                group_id TEXT NOT NULL,
                sender_id TEXT NOT NULL,
                body TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
                FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE
            );
            "#,
        )?;
        Ok(Self { connection })
    }

    pub fn create_account(
        &mut self,
        name: &str,
        email: &str,
        password: &str,
    ) -> Result<Account, DatabaseError> {
        let name = name.trim();
        let email = email.trim().to_lowercase();
        if name.len() < 2 {
            return Err(DatabaseError::InvalidInput(
                "Name must be at least 2 characters".to_string(),
            ));
        }
        if !email.contains('@') || !email.contains('.') {
            return Err(DatabaseError::InvalidInput(
                "Enter a valid email address".to_string(),
            ));
        }
        if password.len() < 10 {
            return Err(DatabaseError::InvalidInput(
                "Password must be at least 10 characters".to_string(),
            ));
        }

        let salt = SaltString::generate(&mut OsRng);
        let password_hash = Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map_err(|_| DatabaseError::Password)?
            .to_string();
        let id = Uuid::new_v4();
        let timestamp = "2026-12-19T23:53:10Z";

        let result = self.connection.execute(
            "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id.to_string(), name, email, password_hash, timestamp],
        );
        match result {
            Ok(_) => {}
            Err(rusqlite::Error::SqliteFailure(error, _))
                if error.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                return Err(DatabaseError::DuplicateAccount);
            }
            Err(error) => return Err(DatabaseError::Sql(error)),
        }
        self.connection.execute(
            "INSERT INTO profiles (user_id) VALUES (?1)",
            params![id.to_string()],
        )?;

        Ok(Account {
            id,
            name: name.to_string(),
            email,
        })
    }

    pub fn login(&mut self, email: &str, password: &str) -> Result<Account, DatabaseError> {
        let email = email.trim().to_lowercase();
        let row: Option<(String, String, String)> = self
            .connection
            .query_row(
                "SELECT id, name, password_hash FROM users WHERE email = ?1",
                params![email],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;

        let Some((id, name, password_hash)) = row else {
            return Err(DatabaseError::InvalidCredentials);
        };
        let parsed = PasswordHash::new(&password_hash).map_err(|_| DatabaseError::Password)?;
        Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .map_err(|_| DatabaseError::InvalidCredentials)?;

        Ok(Account {
            id: Uuid::parse_str(&id)
                .map_err(|_| DatabaseError::InvalidInput("Corrupt account id".to_string()))?,
            name,
            email,
        })
    }

    pub fn create_group(
        &mut self,
        owner_id: Uuid,
        name: &str,
        category: &str,
    ) -> Result<Group, DatabaseError> {
        let name = name.trim();
        if name.len() < 2 {
            return Err(DatabaseError::InvalidInput(
                "Group name must be at least 2 characters".to_string(),
            ));
        }
        let id = Uuid::new_v4();
        let timestamp = "2026-12-19T23:53:10Z";
        self.connection.execute(
            "INSERT INTO groups (id, name, category, owner_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id.to_string(), name, category, owner_id.to_string(), timestamp],
        )?;
        self.connection.execute(
            "INSERT INTO group_memberships (group_id, user_id, role, joined_at) VALUES (?1, ?2, 'owner', ?3)",
            params![id.to_string(), owner_id.to_string(), timestamp],
        )?;
        Ok(Group {
            id,
            name: name.to_string(),
            category: category.to_string(),
            member_count: 1,
        })
    }

    pub fn list_groups(&mut self, account_id: Uuid) -> Result<Vec<Group>, DatabaseError> {
        let mut statement = self.connection.prepare(
            r#"
            SELECT g.id, g.name, g.category,
                   (SELECT COUNT(*) FROM group_memberships gm WHERE gm.group_id = g.id)
            FROM groups g
            JOIN group_memberships m ON m.group_id = g.id
            WHERE m.user_id = ?1
            ORDER BY g.created_at DESC
            "#,
        )?;
        let rows = statement.query_map(params![account_id.to_string()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })?;
        let mut groups = Vec::new();
        for row in rows {
            let (id, name, category, member_count) = row?;
            groups.push(Group {
                id: Uuid::parse_str(&id).unwrap_or_else(|_| Uuid::nil()),
                name,
                category,
                member_count,
            });
        }
        Ok(groups)
    }

    pub fn save_preferences(
        &mut self,
        account_id: Uuid,
        group_id: Uuid,
        preferences: PreferenceInput,
    ) -> Result<(), DatabaseError> {
        if preferences.budget_min < 0.0
            || preferences.budget_max < preferences.budget_min
            || preferences.travel_limit_miles < 0.0
            || !(0.0..=100.0).contains(&preferences.willingness_to_compromise)
        {
            return Err(DatabaseError::InvalidInput(
                "Preference values are out of range".to_string(),
            ));
        }
        let is_member: bool = self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM group_memberships WHERE group_id = ?1 AND user_id = ?2)",
            params![group_id.to_string(), account_id.to_string()],
            |row| row.get(0),
        )?;
        if !is_member {
            return Err(DatabaseError::InvalidInput(
                "You are not a member of this group".to_string(),
            ));
        }

        let id = Uuid::new_v4();
        let timestamp = "2026-12-19T23:53:10Z";
        self.connection.execute(
            r#"
            INSERT INTO private_preferences (
                id, group_id, user_id, budget_min, budget_max, available_slots,
                travel_limit_miles, deal_breakers, activity_preferences,
                food_preferences, willingness_to_compromise, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
            ON CONFLICT(group_id, user_id) DO UPDATE SET
                budget_min=excluded.budget_min,
                budget_max=excluded.budget_max,
                available_slots=excluded.available_slots,
                travel_limit_miles=excluded.travel_limit_miles,
                deal_breakers=excluded.deal_breakers,
                activity_preferences=excluded.activity_preferences,
                food_preferences=excluded.food_preferences,
                willingness_to_compromise=excluded.willingness_to_compromise,
                updated_at=excluded.updated_at
            "#,
            params![
                id.to_string(),
                group_id.to_string(),
                account_id.to_string(),
                preferences.budget_min,
                preferences.budget_max,
                serde_json::to_string(&preferences.available_slots)
                    .unwrap_or_else(|_| "[]".to_string()),
                preferences.travel_limit_miles,
                serde_json::to_string(&preferences.deal_breakers)
                    .unwrap_or_else(|_| "[]".to_string()),
                serde_json::to_string(&preferences.activity_preferences)
                    .unwrap_or_else(|_| "[]".to_string()),
                serde_json::to_string(&preferences.food_preferences)
                    .unwrap_or_else(|_| "[]".to_string()),
                preferences.willingness_to_compromise,
                timestamp,
            ],
        )?;
        Ok(())
    }

    pub fn list_group_messages(
        &mut self,
        account_id: Uuid,
        group_id: Uuid,
    ) -> Result<Vec<ChatMessage>, DatabaseError> {
        self.ensure_group_member(account_id, group_id)?;
        let mut statement = self.connection.prepare(
            r#"
            SELECT m.id, m.group_id, m.sender_id, u.name, m.body, m.created_at
            FROM group_messages m
            JOIN users u ON u.id = m.sender_id
            WHERE m.group_id = ?1
            ORDER BY m.created_at ASC, m.rowid ASC
            "#,
        )?;
        let rows = statement.query_map(params![group_id.to_string()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?;
        let mut messages = Vec::new();
        for row in rows {
            let (id, group_id, sender_id, sender_name, body, created_at) = row?;
            messages.push(ChatMessage {
                id: Uuid::parse_str(&id)
                    .map_err(|_| DatabaseError::InvalidInput("Corrupt message id".to_string()))?,
                group_id: Uuid::parse_str(&group_id)
                    .map_err(|_| DatabaseError::InvalidInput("Corrupt group id".to_string()))?,
                sender_id: Uuid::parse_str(&sender_id)
                    .map_err(|_| DatabaseError::InvalidInput("Corrupt sender id".to_string()))?,
                sender_name,
                body,
                created_at,
            });
        }
        Ok(messages)
    }

    pub fn send_group_message(
        &mut self,
        account_id: Uuid,
        group_id: Uuid,
        body: &str,
    ) -> Result<ChatMessage, DatabaseError> {
        let body = body.trim();
        if body.is_empty() || body.chars().count() > 2000 {
            return Err(DatabaseError::InvalidInput(
                "Message must contain 1–2000 characters".to_string(),
            ));
        }
        self.ensure_group_member(account_id, group_id)?;
        let (sender_name,): (String,) = self.connection.query_row(
            "SELECT name FROM users WHERE id = ?1",
            params![account_id.to_string()],
            |row| Ok((row.get(0)?,)),
        )?;
        let id = Uuid::new_v4();
        let created_at = format!(
            "{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|error| DatabaseError::InvalidInput(error.to_string()))?
                .as_millis()
        );
        self.connection.execute(
            "INSERT INTO group_messages (id, group_id, sender_id, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                id.to_string(),
                group_id.to_string(),
                account_id.to_string(),
                body,
                created_at
            ],
        )?;
        Ok(ChatMessage {
            id,
            group_id,
            sender_id: account_id,
            sender_name,
            body: body.to_string(),
            created_at,
        })
    }

    fn ensure_group_member(&self, account_id: Uuid, group_id: Uuid) -> Result<(), DatabaseError> {
        let is_member: bool = self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM group_memberships WHERE group_id = ?1 AND user_id = ?2)",
            params![group_id.to_string(), account_id.to_string()],
            |row| row.get(0),
        )?;
        if !is_member {
            return Err(DatabaseError::InvalidInput(
                "You are not a member of this group".to_string(),
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn group_chat_persists_messages_and_checks_membership() {
        let mut database = Database::open(":memory:").expect("open in-memory database");
        let account = database
            .create_account("Chat User", "chat@example.com", "correct-horse-battery")
            .expect("create account");
        let group = database
            .create_group(account.id, "Weekend plans", "Friends")
            .expect("create group");

        let sent = database
            .send_group_message(account.id, group.id, "  Hello everyone  ")
            .expect("send message");
        assert_eq!(sent.body, "Hello everyone");

        let messages = database
            .list_group_messages(account.id, group.id)
            .expect("list group messages");
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].id, sent.id);
        assert_eq!(messages[0].body, "Hello everyone");

        let outsider = Uuid::new_v4();
        assert!(database.list_group_messages(outsider, group.id).is_err());
        assert!(
            database
                .send_group_message(outsider, group.id, "Unauthorized")
                .is_err()
        );
        assert!(
            database
                .send_group_message(account.id, group.id, "  ")
                .is_err()
        );
    }
}
