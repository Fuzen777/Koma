//! Integration tests spawning the compiled `koma` CLI binary and stdio MCP server.

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tempfile::TempDir;

const KOMA_BIN: &str = env!("CARGO_BIN_EXE_Koma-CLI");
/// The `koma` command, which runs the program above.
const KOMA_LAUNCHER: &str = env!("CARGO_BIN_EXE_koma");

fn run_koma(data_dir: &Path, cwd: &Path, args: &[&str]) -> Value {
    run_koma_at_effort(data_dir, cwd, args, "")
}

/// Runs the CLI with `CLAUDE_EFFORT` set to `effort`, whatever the test run's own environment has.
fn run_koma_at_effort(data_dir: &Path, cwd: &Path, args: &[&str], effort: &str) -> Value {
    let output = Command::new(KOMA_BIN)
        .current_dir(cwd)
        .env("KOMA_DATA_DIR", data_dir)
        .env("CLAUDE_EFFORT", effort)
        .args(args)
        .output()
        .expect("spawn koma binary");

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    assert!(
        output.status.success(),
        "koma {:?} failed (status: {:?})\nstdout: {stdout}\nstderr: {stderr}",
        args,
        output.status.code()
    );
    let parsed: Value = serde_json::from_str(&stdout)
        .unwrap_or_else(|e| panic!("invalid JSON stdout for {:?}: {e}\nstdout: {stdout}", args));
    assert_eq!(parsed["ok"], true, "expected ok:true in {parsed}");
    parsed["data"].clone()
}

#[test]
fn cli_end_to_end_workflow() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj_a = sandbox.path().join("Kotodama");
    let proj_b = sandbox.path().join("Tsundoku");
    let nested = proj_a.join("src").join("audio");
    fs::create_dir_all(&nested).expect("create nested dir");
    fs::create_dir_all(&proj_b).expect("create proj_b");

    // 1. Initialize both projects.
    let init_a = run_koma(
        &data_dir,
        &proj_a,
        &["init", "--prefix", "KOTO", "--name", "Kotodama", "--json"],
    );
    assert_eq!(init_a["prefix"], "KOTO");
    run_koma(
        &data_dir,
        &proj_b,
        &["init", "--prefix", "TSUN", "--name", "Tsundoku", "--json"],
    );

    // 2. Create tasks from a deep subdirectory (`proj_a/src/audio`).
    let t1 = run_koma(
        &data_dir,
        &nested,
        &[
            "create",
            "Fix gapless playback",
            "-d",
            "Core mixer defect.",
            "--type",
            "bug",
            "--status",
            "pending",
            "-p",
            "6",
            "--json",
        ],
    );
    assert_eq!(t1["task"]["id"], "KOTO-001");

    let t2 = run_koma(
        &data_dir,
        &nested,
        &[
            "create",
            "Dependent EQ slider",
            "-d",
            "Depends on @KOTO-001 cleanly.",
            "--status",
            "pending",
            "-p",
            "10",
            "--blocked-by",
            "KOTO-001",
            "--json",
        ],
    );
    assert_eq!(t2["task"]["id"], "KOTO-002");

    let t3 = run_koma(
        &data_dir,
        &nested,
        &[
            "create",
            "Tune keyboard focus ring",
            "--status",
            "triage",
            "-p",
            "9",
            "-l",
            "quick-win",
            "--json",
        ],
    );
    assert_eq!(t3["task"]["id"], "KOTO-003");

    // 3. Ready queue excludes blocked KOTO-002 and puts P9 KOTO-003 ahead of P6 KOTO-001.
    let ready = run_koma(&data_dir, &nested, &["ready", "--json"]);
    let ready_arr = ready.as_array().expect("ready array");
    assert_eq!(ready_arr.len(), 2);
    assert_eq!(ready_arr[0]["id"], "KOTO-003");
    assert_eq!(ready_arr[1]["id"], "KOTO-001");
    assert!(ready_arr[0].get("description").is_none());
    let full_ready = run_koma(&data_dir, &nested, &["ready", "--full", "--json"]);
    assert_eq!(full_ready[0]["task"]["id"], "KOTO-003");
    assert!(full_ready[0]["task"]["description"].is_string());

    // 4. Filter list by --quick-win and append comment.
    let quick_wins = run_koma(&data_dir, &nested, &["list", "--quick-win", "--json"]);
    assert_eq!(quick_wins.as_array().unwrap().len(), 1);
    assert_eq!(quick_wins[0]["comment_count"], 0);
    let full_quick_wins = run_koma(
        &data_dir,
        &nested,
        &["list", "--quick-win", "--full", "--json"],
    );
    assert_eq!(full_quick_wins[0]["task"]["id"], quick_wins[0]["id"]);
    assert!(full_quick_wins[0]["task"]["comments"].is_array());

    let commented = run_koma(
        &data_dir,
        &nested,
        &[
            "comment",
            "KOTO-001",
            "Reproduced on WASAPI output.",
            "--author",
            "Fuzen",
            "--author-type",
            "human",
            "--json",
        ],
    );
    assert_eq!(commented["task"]["comments"].as_array().unwrap().len(), 1);

    // 5. Move KOTO-001 -> TSUN with mention rewrite, then resolve by old alias.
    let moved = run_koma(
        &data_dir,
        &nested,
        &[
            "move",
            "KOTO-001",
            "--to",
            "TSUN",
            "--rewrite-mentions",
            "--json",
        ],
    );
    assert_eq!(moved["old_id"], "KOTO-001");
    assert_eq!(moved["new_id"], "TSUN-001");

    let shown_alias = run_koma(&data_dir, &nested, &["show", "KOTO-001", "--json"]);
    assert_eq!(shown_alias["record"]["task"]["id"], "TSUN-001");

    let shown_koto2 = run_koma(&data_dir, &nested, &["show", "KOTO-002", "--json"]);
    assert!(
        shown_koto2["record"]["task"]["description"]
            .as_str()
            .unwrap()
            .contains("@TSUN-001")
    );

    // 6. Verify `.koma` UUID tracker (no `.tasks/` created), move folder, and verify auto-relink.
    assert!(proj_b.join(".koma").is_file());
    assert!(!proj_b.join(".tasks").exists());
    let moved_proj_b = sandbox.path().join("TsundokuRelocated");
    fs::rename(&proj_b, &moved_proj_b).expect("rename proj_b");
    let prime_moved = run_koma(&data_dir, &moved_proj_b, &["prime", "--json"]);
    assert_eq!(prime_moved["active_project"]["prefix"], "TSUN");
    assert_eq!(prime_moved["active_project"]["path_exists"], true);
    let tsun_tasks = run_koma(&data_dir, &moved_proj_b, &["list", "--json"]);
    assert_eq!(tsun_tasks.as_array().unwrap().len(), 1);
    assert_eq!(tsun_tasks[0]["id"], "TSUN-001");

    // 7. Verify `koma prime` and `koma delete`.
    let prime = run_koma(&data_dir, &nested, &["prime", "--json"]);
    assert_eq!(prime["active_project"]["prefix"], "KOTO");
    assert!(prime["active_project"]["path"].is_string());
    assert!(prime.get("projects").is_none());
    let prime = run_koma(
        &data_dir,
        &nested,
        &["prime", "--include-projects", "--json"],
    );
    assert!(prime["projects"][0]["path"].is_string());
    let listed = run_koma(&data_dir, &nested, &["projects", "list", "--json"]);
    assert_eq!(listed, prime["projects"]);
    assert!(listed[0].get("config").is_none());
    let full = run_koma(
        &data_dir,
        &nested,
        &["projects", "list", "--full", "--json"],
    );
    assert!(full[0]["config"]["statuses"].is_array());

    let deleted = run_koma(&data_dir, &nested, &["delete", "KOTO-003", "--json"]);
    assert_eq!(deleted["deleted"], true);
}

#[test]
fn mcp_stdio_round_trip() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj = sandbox.path().join("Kotodama");
    fs::create_dir_all(&proj).expect("create proj dir");

    run_koma(
        &data_dir,
        &proj,
        &["init", "--prefix", "KOTO", "--name", "Kotodama", "--json"],
    );

    let mut child = Command::new(KOMA_BIN)
        .current_dir(&proj)
        .env("KOMA_DATA_DIR", &data_dir)
        .arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn koma mcp");

    {
        let mut stdin = child.stdin.take().expect("open stdin");
        let requests = [
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2024-11-05" }
            }),
            // Notification must produce zero lines on stdout.
            json!({
                "jsonrpc": "2.0",
                "method": "notifications/initialized"
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/list"
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "koma_create_task",
                    "arguments": {
                        "title": "Build MCP stdio transport",
                        "priority": 8,
                        "status": "pending",
                        "labels": ["quick-win"]
                    }
                }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "koma_ready_tasks",
                    "arguments": {}
                }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {
                    "name": "koma_add_comment",
                    "arguments": {
                        "id": "KOTO-001",
                        "body": "Verified stdio transport cleanly."
                    }
                }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {
                    "name": "koma_get_task",
                    "arguments": { "id": "KOTO-001" }
                }
            }),
        ];

        for req in requests {
            writeln!(stdin, "{}", serde_json::to_string(&req).unwrap()).expect("write request");
        }
        stdin.flush().expect("flush stdin");
    }

    // Hard 10-second timeout ceiling per testing guardrails.
    let deadline = Instant::now() + Duration::from_secs(10);
    let status = loop {
        match child.try_wait().expect("poll koma mcp child") {
            Some(exit) => break exit,
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                panic!("koma mcp exceeded 10-second test deadline");
            }
            None => thread::sleep(Duration::from_millis(25)),
        }
    };
    assert!(status.success(), "koma mcp exited with {status:?}");

    let stdout = child.stdout.take().expect("take stdout");
    let lines: Vec<String> = BufReader::new(stdout)
        .lines()
        .collect::<Result<Vec<_>, _>>()
        .expect("read stdout lines");

    // 7 messages sent, 1 notification -> strictly 6 JSON-RPC responses.
    assert_eq!(
        lines.len(),
        6,
        "expected 6 stdout JSON lines, got {lines:?}"
    );

    let responses: Vec<Value> = lines
        .iter()
        .map(|line| {
            serde_json::from_str(line)
                .unwrap_or_else(|e| panic!("stdout line is not valid JSON: {e}\nline: {line}"))
        })
        .collect();

    assert_eq!(responses[0]["id"], 1);
    assert_eq!(responses[1]["id"], 2);
    assert_eq!(
        responses[1]["result"]["tools"].as_array().unwrap().len(),
        25
    );

    let ready_text = responses[3]["result"]["content"][0]["text"]
        .as_str()
        .unwrap();
    let ready_items: Vec<Value> = serde_json::from_str(ready_text).unwrap();
    assert_eq!(ready_items.len(), 1);
    assert_eq!(ready_items[0]["id"], "KOTO-001");

    let detail_text = responses[5]["result"]["content"][0]["text"]
        .as_str()
        .unwrap();
    let detail: Value = serde_json::from_str(detail_text).unwrap();
    assert_eq!(
        detail["record"]["task"]["comments"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        detail["record"]["task"]["comments"][0]["author_type"],
        "agent"
    );
}

#[test]
fn mcp_stdio_no_destructive_blocks_delete_and_move() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj = sandbox.path().join("Kotodama");
    fs::create_dir_all(&proj).expect("create proj dir");

    run_koma(
        &data_dir,
        &proj,
        &["init", "--prefix", "KOTO", "--name", "Kotodama", "--json"],
    );

    let mut child = Command::new(KOMA_BIN)
        .current_dir(&proj)
        .env("KOMA_DATA_DIR", &data_dir)
        .args(["mcp", "--no-destructive"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn koma mcp --no-destructive");

    {
        let mut stdin = child.stdin.take().expect("open stdin");
        let requests = [
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/list"
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": "koma_create_task", "arguments": { "title": "Keep me" } }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": { "name": "koma_prime", "arguments": {} }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": { "name": "koma_delete_task", "arguments": { "id": "KOTO-001" } }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": { "name": "koma_move_task", "arguments": { "id": "KOTO-001", "target_project": "KOTO" } }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": { "name": "koma_update_project", "arguments": { "subprojects": { "add": [{ "name": "Audio" }] } } }
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 7,
                "method": "tools/call",
                "params": { "name": "koma_update_project", "arguments": { "subprojects": { "remove": [{ "id": "audio" }] } } }
            }),
        ];

        for req in requests {
            writeln!(stdin, "{}", serde_json::to_string(&req).unwrap()).expect("write request");
        }
        stdin.flush().expect("flush stdin");
    }

    let deadline = Instant::now() + Duration::from_secs(10);
    let status = loop {
        match child.try_wait().expect("poll koma mcp child") {
            Some(exit) => break exit,
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                panic!("koma mcp --no-destructive exceeded 10-second test deadline");
            }
            None => thread::sleep(Duration::from_millis(25)),
        }
    };
    assert!(
        status.success(),
        "koma mcp --no-destructive exited with {status:?}"
    );

    let stdout = child.stdout.take().expect("take stdout");
    let lines: Vec<String> = BufReader::new(stdout)
        .lines()
        .collect::<Result<Vec<_>, _>>()
        .expect("read stdout lines");
    assert_eq!(lines.len(), 7);

    let responses: Vec<Value> = lines
        .iter()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();

    let tool_names: Vec<&str> = responses[0]["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t.get("name").and_then(Value::as_str))
        .collect();
    assert_eq!(tool_names.len(), 23);
    assert!(tool_names.contains(&"koma_notify"));
    assert!(!tool_names.contains(&"koma_delete_task"));
    assert!(!tool_names.contains(&"koma_move_task"));

    assert_eq!(responses[1]["result"]["isError"], false);

    let prime_text = responses[2]["result"]["content"][0]["text"]
        .as_str()
        .unwrap();
    let prime_val: Value = serde_json::from_str(prime_text).unwrap();
    let prime_tools: Vec<&str> = prime_val["mcp_tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    assert_eq!(prime_tools.len(), 23);
    assert!(prime_tools.contains(&"koma_notify"));
    assert!(!prime_tools.contains(&"koma_delete_task"));
    assert!(!prime_tools.contains(&"koma_move_task"));

    for (idx, tool_name) in [(3, "koma_delete_task"), (4, "koma_move_task")] {
        assert_eq!(responses[idx]["result"]["isError"], true, "{tool_name}");
        let err_text = responses[idx]["result"]["content"][0]["text"]
            .as_str()
            .unwrap();
        let err_val: Value = serde_json::from_str(err_text).unwrap();
        assert_eq!(err_val["code"], "TOOL_DISABLED", "{tool_name}");
    }
    assert_eq!(responses[5]["result"]["isError"], false);
    assert_eq!(responses[6]["result"]["isError"], true);
    let remove_err: Value = serde_json::from_str(
        responses[6]["result"]["content"][0]["text"]
            .as_str()
            .unwrap(),
    )
    .unwrap();
    assert_eq!(remove_err["code"], "TOOL_DISABLED");
}

#[test]
fn cli_subproject_crud_and_stdin_batch() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj = sandbox.path().join("Kotodama");
    fs::create_dir_all(&proj).expect("create proj dir");

    run_koma(
        &data_dir,
        &proj,
        &["init", "--prefix", "KOTO", "--name", "Kotodama", "--json"],
    );

    let added = run_koma(
        &data_dir,
        &proj,
        &[
            "subproject",
            "add",
            "Audio Engine",
            "--folder",
            "src/audio",
            "--json",
        ],
    );
    assert_eq!(added["added"], json!(["audio-engine"]));

    let listed = run_koma(&data_dir, &proj, &["subproject", "list", "--json"]);
    assert_eq!(listed.as_array().unwrap().len(), 1);
    assert_eq!(listed[0]["id"], "audio-engine");

    let updated = run_koma(
        &data_dir,
        &proj,
        &[
            "subproject",
            "update",
            "audio-engine",
            "--name",
            "Audio",
            "--clear-folder",
            "--json",
        ],
    );
    assert_eq!(updated["subprojects"][0]["name"], "Audio");
    assert!(updated["subprojects"][0].get("folder").is_none());

    // Batch apply via stdin.
    let mut child = Command::new(KOMA_BIN)
        .current_dir(&proj)
        .env("KOMA_DATA_DIR", &data_dir)
        .args(["subproject", "apply", "--stdin", "--json"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn koma subproject apply");
    {
        let mut stdin = child.stdin.take().unwrap();
        let patch = json!({
            "add": [{ "id": "ui", "name": "UI" }],
            "remove": [{ "id": "audio-engine" }]
        });
        write!(stdin, "{patch}").unwrap();
    }
    let out = child.wait_with_output().expect("wait apply");
    assert!(
        out.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    let parsed: Value = serde_json::from_slice(&out.stdout).expect("parse apply JSON");
    assert_eq!(parsed["ok"], true);
    assert_eq!(parsed["data"]["added"], json!(["ui"]));
    assert_eq!(parsed["data"]["removed"], json!(["audio-engine"]));

    let removed = run_koma(&data_dir, &proj, &["subproject", "remove", "ui", "--json"]);
    assert_eq!(removed["removed"], json!(["ui"]));
    let final_list = run_koma(&data_dir, &proj, &["subproject", "list", "--json"]);
    assert!(final_list.as_array().unwrap().is_empty());
}

#[test]
fn cli_subproject_archive_and_unarchive_keeps_tasks_visible() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj = sandbox.path().join("Proj");
    fs::create_dir_all(&proj).expect("create proj");

    run_koma(
        &data_dir,
        &proj,
        &["init", "--name", "Proj", "--prefix", "PRJ", "--json"],
    );
    run_koma(
        &data_dir,
        &proj,
        &["subproject", "add", "Legacy", "--id", "legacy", "--json"],
    );
    run_koma(
        &data_dir,
        &proj,
        &["subproject", "add", "Active", "--id", "active", "--json"],
    );
    run_koma(
        &data_dir,
        &proj,
        &[
            "create",
            "Legacy open task",
            "--subproject",
            "legacy",
            "--json",
        ],
    );

    let archived = run_koma(
        &data_dir,
        &proj,
        &["subproject", "archive", "legacy", "--json"],
    );
    assert_eq!(archived["updated"], json!(["legacy"]));

    let active_list = run_koma(&data_dir, &proj, &["subproject", "list", "--json"]);
    assert_eq!(active_list.as_array().unwrap().len(), 1);
    assert_eq!(active_list[0]["id"], "active");

    let all_list = run_koma(
        &data_dir,
        &proj,
        &["subproject", "list", "--include-archived", "--json"],
    );
    assert_eq!(all_list.as_array().unwrap().len(), 2);
    assert_eq!(all_list[0]["archived"], true);

    let listed_tasks = run_koma(&data_dir, &proj, &["list", "--json"]);
    assert_eq!(listed_tasks.as_array().unwrap().len(), 1);
    assert_eq!(listed_tasks[0]["subproject"], "legacy");
    let ready = run_koma(&data_dir, &proj, &["ready", "--json"]);
    assert_eq!(ready.as_array().unwrap().len(), 1);

    run_koma(
        &data_dir,
        &proj,
        &["subproject", "unarchive", "legacy", "--json"],
    );
    let restored_list = run_koma(&data_dir, &proj, &["subproject", "list", "--json"]);
    assert_eq!(restored_list.as_array().unwrap().len(), 2);

    run_koma(
        &data_dir,
        &proj,
        &[
            "subproject",
            "update",
            "legacy",
            "--archived",
            "true",
            "--json",
        ],
    );
    let rearchived = run_koma(&data_dir, &proj, &["subproject", "list", "--json"]);
    assert_eq!(rearchived.as_array().unwrap().len(), 1);
    run_koma(
        &data_dir,
        &proj,
        &[
            "subproject",
            "update",
            "legacy",
            "--archived",
            "false",
            "--json",
        ],
    );
    let final_list = run_koma(&data_dir, &proj, &["subproject", "list", "--json"]);
    assert_eq!(final_list.as_array().unwrap().len(), 2);
}

#[test]
fn cli_subproject_remove_delete_tasks_respects_done_and_files_flags() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj = sandbox.path().join("Proj");
    fs::create_dir_all(&proj).expect("create proj");
    let source_dir = proj.join("apps").join("media");
    fs::create_dir_all(&source_dir).expect("create source folder");
    fs::write(source_dir.join("keep.txt"), "safe").expect("write keep.txt");

    let init_proj = run_koma(
        &data_dir,
        &proj,
        &["init", "--name", "Proj", "--prefix", "PRJ", "--json"],
    );
    let proj_uid = init_proj["uid"].as_str().unwrap().to_string();
    run_koma(
        &data_dir,
        &proj,
        &[
            "subproject",
            "add",
            "Media",
            "--id",
            "media",
            "--folder",
            "apps/media",
            "--json",
        ],
    );
    run_koma(
        &data_dir,
        &proj,
        &["subproject", "add", "Docs", "--id", "docs", "--json"],
    );

    let open = run_koma(
        &data_dir,
        &proj,
        &["create", "Open media", "--subproject", "media", "--json"],
    );
    let open_id = open["task"]["id"].as_str().unwrap().to_string();
    let parked = run_koma(
        &data_dir,
        &proj,
        &[
            "create",
            "Parked media",
            "--status",
            "parked",
            "--subproject",
            "media",
            "--json",
        ],
    );
    let parked_id = parked["task"]["id"].as_str().unwrap().to_string();
    let done = run_koma(
        &data_dir,
        &proj,
        &[
            "create",
            "Done media",
            "--status",
            "done",
            "--subproject",
            "media",
            "--json",
        ],
    );
    let done_id = done["task"]["id"].as_str().unwrap().to_string();
    run_koma(
        &data_dir,
        &proj,
        &["file", "new", &open_id, "notes.md", "--json"],
    );

    // --include-done without --delete-tasks must fail.
    let bad = Command::new(KOMA_BIN)
        .current_dir(&proj)
        .env("KOMA_DATA_DIR", &data_dir)
        .args(["subproject", "remove", "media", "--include-done", "--json"])
        .output()
        .expect("run bad remove");
    assert!(!bad.status.success());

    let removed = run_koma(
        &data_dir,
        &proj,
        &["subproject", "remove", "media", "--delete-tasks", "--json"],
    );
    assert_eq!(removed["removed_subproject_id"], "media");
    assert_eq!(removed["tasks_deleted"], 2);
    assert_eq!(removed["tasks_reassigned"], 1);
    assert_eq!(removed["task_files_deleted"], 0);
    assert!(source_dir.join("keep.txt").is_file());
    assert!(
        data_dir
            .join("files")
            .join(&proj_uid)
            .join(&open_id)
            .is_dir()
    );

    let remaining = run_koma(&data_dir, &proj, &["list", "--include-archived", "--json"]);
    let ids: Vec<&str> = remaining
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect();
    assert!(!ids.contains(&open_id.as_str()));
    assert!(!ids.contains(&parked_id.as_str()));
    assert!(ids.contains(&done_id.as_str()));
    let done_detail = run_koma(&data_dir, &proj, &["show", &done_id, "--json"]);
    assert!(done_detail["record"]["task"].get("subproject").is_none());

    // Delete docs with --delete-tasks --include-done --delete-files.
    let docs_done = run_koma(
        &data_dir,
        &proj,
        &[
            "create",
            "Done docs",
            "--status",
            "done",
            "--subproject",
            "docs",
            "--json",
        ],
    );
    let docs_done_id = docs_done["task"]["id"].as_str().unwrap().to_string();
    run_koma(
        &data_dir,
        &proj,
        &["file", "new", &docs_done_id, "guide.md", "--json"],
    );
    let wiped = run_koma(
        &data_dir,
        &proj,
        &[
            "subproject",
            "remove",
            "docs",
            "--delete-tasks",
            "--include-done",
            "--delete-files",
            "--json",
        ],
    );
    assert_eq!(wiped["tasks_deleted"], 1);
    assert_eq!(wiped["task_files_deleted"], 1);
    assert!(
        !data_dir
            .join("files")
            .join(&proj_uid)
            .join(&docs_done_id)
            .is_dir()
    );
}

#[test]
fn cli_skill_status_and_install_respect_skill_home() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let skill_home = sandbox.path().join("home");
    let cwd = sandbox.path().join("work");
    fs::create_dir_all(&skill_home).expect("create home");
    fs::create_dir_all(&cwd).expect("create cwd");

    let run_with_home = |args: &[&str]| -> Value {
        let output = Command::new(KOMA_BIN)
            .current_dir(&cwd)
            .env("KOMA_DATA_DIR", &data_dir)
            .env("KOMA_SKILL_HOME", &skill_home)
            .args(args)
            .output()
            .expect("run koma skill command");
        assert!(
            output.status.success(),
            "stderr: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        let parsed: Value = serde_json::from_slice(&output.stdout).expect("parse JSON");
        assert_eq!(parsed["ok"], true);
        parsed["data"].clone()
    };

    let before = run_with_home(&["skill", "status", "--json"]);
    assert_eq!(
        before["skills"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        vec!["koma-grill", "koma-work", "koma-cycle"]
    );
    assert_eq!(before["targets"][0]["installed_count"], 0);
    assert_eq!(before["targets"][0]["total_count"], 3);

    // Filtered single-skill install leaves siblings and other targets untouched.
    let single = run_with_home(&[
        "skill",
        "install",
        "--target",
        "claude",
        "--skill",
        "koma-cycle",
        "--json",
    ]);
    assert_eq!(single["target"], "claude");
    assert_eq!(single["installed_count"], 1);
    let claude_cycle_file = skill_home
        .join(".claude")
        .join("skills")
        .join("koma-cycle")
        .join("SKILL.md");
    assert!(claude_cycle_file.is_file());
    assert!(
        !skill_home
            .join(".claude")
            .join("skills")
            .join("koma-work")
            .join("SKILL.md")
            .exists()
    );

    // Filtered status shows only the requested skill.
    let filtered_status = run_with_home(&["skill", "status", "--skill", "koma-cycle", "--json"]);
    assert_eq!(filtered_status["skills"].as_array().unwrap().len(), 1);
    assert_eq!(filtered_status["targets"][1]["up_to_date_count"], 1);
    assert_eq!(filtered_status["targets"][0]["up_to_date_count"], 0);

    // Default install installs the full 3-skill suite into `agents`.
    let installed = run_with_home(&["skill", "install", "--json"]);
    assert_eq!(installed["target"], "agents");
    assert_eq!(installed["installed_count"], 3);
    assert_eq!(installed["up_to_date_count"], 3);

    for id in ["koma-grill", "koma-work", "koma-cycle"] {
        assert!(
            skill_home
                .join(".agents")
                .join("skills")
                .join(id)
                .join("SKILL.md")
                .is_file()
        );
    }
    let after = run_with_home(&["skill", "status", "--json"]);
    assert_eq!(after["targets"][0]["up_to_date_count"], 3);
    assert_eq!(after["targets"][1]["up_to_date_count"], 1);
    assert_eq!(after["targets"][2]["installed_count"], 0);
}

#[test]
fn cli_records_the_agent_reasoning_effort() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let project = sandbox.path().join("Kotodama");
    std::fs::create_dir_all(&project).unwrap();
    run_koma(
        &data_dir,
        &project,
        &["init", "--name", "Kotodama", "--prefix", "KOTO", "--json"],
    );
    run_koma(&data_dir, &project, &["create", "Task", "--json"]);

    let agent = ["--author", "Claude", "--author-type", "agent", "--json"];
    let comment = |extra: &[&str], effort: &str| {
        let args = [&["comment", "KOTO-001", "Note."], extra].concat();
        let task = run_koma_at_effort(&data_dir, &project, &args, effort);
        let comments = task["task"]["comments"].as_array().unwrap().clone();
        comments.last().unwrap().get("reasoning_effort").cloned()
    };
    assert_eq!(comment(&agent, "high"), Some("high".into()));
    assert_eq!(comment(&agent, ""), None);
    assert_eq!(comment(&agent, "not a level"), None);
    let by_flag = [&agent[..], &["--reasoning-effort", "Max"]].concat();
    assert_eq!(comment(&by_flag, "low"), Some("max".into()));
    // A person's comment written from an agent's shell has no effort level.
    assert_eq!(comment(&["--json"], "high"), None);
}

#[test]
fn cli_comment_and_file_commands_link_and_detach_comment_files() {
    let sandbox = TempDir::new().expect("tempdir");
    let data_dir = sandbox.path().join("data");
    let proj = sandbox.path().join("Proj");
    fs::create_dir_all(proj.join("docs")).expect("create docs");
    fs::write(proj.join("docs/spec.md"), "spec").expect("write spec");

    run_koma(
        &data_dir,
        &proj,
        &["init", "--name", "Proj", "--prefix", "PRJ", "--json"],
    );
    let created = run_koma(&data_dir, &proj, &["create", "Comment files", "--json"]);
    let task_id = created["task"]["id"].as_str().unwrap().to_string();

    let commented = run_koma(
        &data_dir,
        &proj,
        &[
            "comment",
            &task_id,
            "See attached files.",
            "--file",
            "docs/spec.md",
            "--new-file",
            "notes.md",
            "--json",
        ],
    );
    let comment_id = commented["task"]["comments"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(commented["task"]["files"].as_array().unwrap().len(), 2);

    // Attach same file at task level and via --comment, then list and detach only the comment link.
    run_koma(
        &data_dir,
        &proj,
        &["file", "add", &task_id, "docs/spec.md", "--json"],
    );
    run_koma(
        &data_dir,
        &proj,
        &[
            "file",
            "new",
            &task_id,
            "followup.md",
            "--comment",
            &comment_id,
            "--json",
        ],
    );

    let listed = run_koma(&data_dir, &proj, &["file", "list", &task_id, "--json"]);
    let arr = listed.as_array().unwrap();
    assert_eq!(arr.len(), 4);
    assert_eq!(
        arr.iter()
            .filter(|f| f.get("comment_id").and_then(Value::as_str) == Some(&comment_id))
            .count(),
        3
    );

    let after_rm = run_koma(
        &data_dir,
        &proj,
        &[
            "file",
            "remove",
            &task_id,
            "docs/spec.md",
            "--comment",
            &comment_id,
            "--json",
        ],
    );
    assert_eq!(after_rm.as_array().unwrap().len(), 3);
    assert!(proj.join("docs/spec.md").is_file());
}

#[test]
fn cli_structured_check_add_and_update() {
    let dir = TempDir::new().expect("tempdir");
    let data_dir = dir.path().join("data");
    let proj = dir.path().join("proj");
    std::fs::create_dir_all(&proj).expect("create proj dir");
    run_koma(
        &data_dir,
        &proj,
        &["init", "--name", "CheckProj", "--prefix", "CHK", "--json"],
    );

    let added = run_koma(
        &data_dir,
        &proj,
        &[
            "check",
            "add",
            "Verify Split Inbox",
            "--main",
            "Open Checks tab",
            "--main",
            "Right-click row to fail",
            "--sub",
            "Resize window narrow",
            "--json",
        ],
    );
    let check_id = added["id"].as_str().unwrap().to_string();
    assert_eq!(
        added["sections"]["main"][0]["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        added["sections"]["sub"][0]["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    let updated = run_koma(
        &data_dir,
        &proj,
        &[
            "check",
            "update",
            &check_id,
            "--title",
            "Verify Split Inbox v2",
            "--sections-json",
            r#"{"main":[{"header":"Core","items":[{"id":"m1","text":"Tick main item","expected":"Clears review"}]}],"sub":[]}"#,
            "--json",
        ],
    );
    assert_eq!(updated["title"], "Verify Split Inbox v2");
    assert_eq!(updated["sections"]["main"][0]["header"], "Core");
    assert_eq!(
        updated["sections"]["main"][0]["items"][0]["expected"],
        "Clears review"
    );

    run_koma(&data_dir, &proj, &["create", "Split inbox", "--json"]);
    run_koma(&data_dir, &proj, &["check", "add", "Unlinked", "--json"]);
    run_koma(
        &data_dir,
        &proj,
        &["check", "link", &check_id, "CHK-001", "--json"],
    );
    let list = |extra: &[&str]| {
        let mut args = vec!["check", "list", "--json"];
        args.extend_from_slice(extra);
        run_koma(&data_dir, &proj, &args)
    };
    let all = list(&[]);
    assert_eq!(all.as_array().unwrap().len(), 2);
    assert!(all[0].get("runs").is_none() && all[0].get("sections").is_none());
    assert!(list(&["--outstanding"]).as_array().unwrap().is_empty());
    let linked = list(&["--task", "CHK-001", "--outstanding"]);
    assert_eq!(linked[0]["id"], json!(check_id));
    assert_eq!(linked[0]["outstanding_for"], json!(["CHK-001"]));
    assert!(linked[0]["last_run"].is_null());
    let full = list(&["--check", &check_id, "--full"]);
    assert_eq!(full.as_array().unwrap().len(), 1);
    assert_eq!(full[0]["sections"]["main"][0]["header"], "Core");
    assert_eq!(full[0]["runs"], json!([]));
}

#[test]
fn cli_duplicates_report_the_total_when_limited() {
    let dir = TempDir::new().expect("tempdir");
    let data_dir = dir.path().join("data");
    let proj = dir.path().join("proj");
    fs::create_dir_all(&proj).expect("create proj dir");
    run_koma(&data_dir, &proj, &["init", "--prefix", "DUP", "--json"]);
    for _ in 0..3 {
        run_koma(
            &data_dir,
            &proj,
            &["create", "Sort the playback queue", "--json"],
        );
    }
    let all = run_koma(&data_dir, &proj, &["duplicates", "--json"]);
    assert_eq!(all["total"], 3);
    assert_eq!(all["pairs"].as_array().unwrap().len(), 3);
    let limited = run_koma(&data_dir, &proj, &["duplicates", "--limit", "1", "--json"]);
    assert_eq!(limited["total"], 3);
    assert_eq!(limited["pairs"].as_array().unwrap().len(), 1);
}

#[test]
fn the_koma_command_passes_everything_through() {
    let temp = TempDir::new().unwrap();
    let launch = |args: &[&str]| {
        Command::new(KOMA_LAUNCHER)
            .current_dir(temp.path())
            .env("KOMA_DATA_DIR", temp.path())
            .args(args)
            .output()
            .expect("spawn the koma command")
    };
    let version = launch(&["version"]);
    assert_eq!(
        String::from_utf8_lossy(&version.stdout).trim(),
        format!("Koma {}", env!("CARGO_PKG_VERSION"))
    );

    // Arguments that a script would cut or change arrive whole.
    let title = "First line\nsecond \"quoted\" 100% ^&| line";
    let refused = launch(&["--json", "--project", title, "list"]);
    assert_eq!(refused.status.code(), Some(1));
    let reply: Value = serde_json::from_slice(&refused.stdout).unwrap();
    assert!(
        reply["error"]["message"].as_str().unwrap().contains(title),
        "{reply}"
    );

    let usage = launch(&["no-such-command"]);
    assert_eq!(usage.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&usage.stderr).contains("Usage: koma "));
}

/// An agent that ends the `koma` command must not leave the MCP server behind it running.
#[cfg(windows)]
#[test]
fn ending_the_koma_command_ends_the_command_line() {
    use std::io::Read;

    let temp = TempDir::new().unwrap();
    let mut launcher = Command::new(KOMA_LAUNCHER)
        .arg("mcp")
        .current_dir(temp.path())
        .env("KOMA_DATA_DIR", temp.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut input = launcher.stdin.take().unwrap();
    let mut output = BufReader::new(launcher.stdout.take().unwrap());
    writeln!(input, r#"{{"jsonrpc":"2.0","id":1,"method":"ping"}}"#).unwrap();
    let mut reply = String::new();
    output.read_line(&mut reply).unwrap();
    assert!(reply.contains("\"id\":1"), "{reply}");

    launcher.kill().unwrap();
    launcher.wait().unwrap();
    // Its output only closes once the program that writes to it is gone. Its input is still open, so it had no other reason.
    let (done, ended) = std::sync::mpsc::channel();
    thread::spawn(move || {
        let _ = output.read_to_end(&mut Vec::new());
        let _ = done.send(());
    });
    assert!(ended.recv_timeout(Duration::from_secs(10)).is_ok());
    drop(input);
}
