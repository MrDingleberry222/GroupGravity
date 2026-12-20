mod db;
mod engine;

use db::Database;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{Manager, State};
use uuid::Uuid;

pub struct AppDatabase(pub Mutex<Database>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationResult {
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    pub name: String,
    pub email: String,
    pub password: String,
}

#[tauri::command]
fn create_account(
    database: State<'_, AppDatabase>,
    input: AccountInput,
) -> Result<db::Account, String> {
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .create_account(&input.name, &input.email, &input.password)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn login(
    database: State<'_, AppDatabase>,
    email: String,
    password: String,
) -> Result<db::Account, String> {
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .login(&email, &password)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_group(
    database: State<'_, AppDatabase>,
    account_id: String,
    name: String,
    category: String,
) -> Result<db::Group, String> {
    let owner_id = Uuid::parse_str(&account_id).map_err(|_| "Invalid account id".to_string())?;
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .create_group(owner_id, &name, &category)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_groups(
    database: State<'_, AppDatabase>,
    account_id: String,
) -> Result<Vec<db::Group>, String> {
    let account_id = Uuid::parse_str(&account_id).map_err(|_| "Invalid account id".to_string())?;
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .list_groups(account_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_group_messages(
    database: State<'_, AppDatabase>,
    account_id: String,
    group_id: String,
) -> Result<Vec<db::ChatMessage>, String> {
    let account_id = Uuid::parse_str(&account_id).map_err(|_| "Invalid account id".to_string())?;
    let group_id = Uuid::parse_str(&group_id).map_err(|_| "Invalid group id".to_string())?;
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .list_group_messages(account_id, group_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn send_group_message(
    database: State<'_, AppDatabase>,
    account_id: String,
    group_id: String,
    body: String,
) -> Result<db::ChatMessage, String> {
    let account_id = Uuid::parse_str(&account_id).map_err(|_| "Invalid account id".to_string())?;
    let group_id = Uuid::parse_str(&group_id).map_err(|_| "Invalid group id".to_string())?;
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .send_group_message(account_id, group_id, &body)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_preferences(
    database: State<'_, AppDatabase>,
    account_id: String,
    group_id: String,
    preferences: db::PreferenceInput,
) -> Result<OperationResult, String> {
    let account_id = Uuid::parse_str(&account_id).map_err(|_| "Invalid account id".to_string())?;
    let group_id = Uuid::parse_str(&group_id).map_err(|_| "Invalid group id".to_string())?;
    database
        .0
        .lock()
        .map_err(|_| "Database is unavailable".to_string())?
        .save_preferences(account_id, group_id, preferences)
        .map_err(|error| error.to_string())?;
    Ok(OperationResult {
        ok: true,
        message: "Preferences saved securely on this device".to_string(),
    })
}

#[tauri::command]
fn evaluate_plan(
    members: Vec<engine::MemberConstraints>,
    plan: engine::PlanConstraints,
) -> engine::CompatibilityResult {
    engine::evaluate(&members, &plan)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            let app_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&app_dir)?;
            let database = Database::open(app_dir.join("groupgravity.sqlite3"))
                .map_err(|error| std::io::Error::other(error.to_string()))?;
            app.manage(AppDatabase(Mutex::new(database)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            create_account,
            login,
            create_group,
            list_groups,
            list_group_messages,
            send_group_message,
            save_preferences,
            evaluate_plan
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
