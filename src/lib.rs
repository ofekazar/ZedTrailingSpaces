use zed_extension_api as zed;

const SERVER_SCRIPT: &str = include_str!("../server/trailing-space-server.js");
const SERVER_SCRIPT_NAME: &str = "trailing-space-server.js";

struct TrailingSpaceHighlighter;

impl zed::Extension for TrailingSpaceHighlighter {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &zed::LanguageServerId,
        _worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let server_path = ensure_server_script()?;

        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: vec![
                server_path.to_string_lossy().into_owned(),
                "--stdio".to_string(),
            ],
            env: Vec::new(),
        })
    }
}

fn ensure_server_script() -> zed::Result<std::path::PathBuf> {
    let server_path = std::env::current_dir()
        .map_err(|error| format!("failed to find extension work directory: {error}"))?
        .join(SERVER_SCRIPT_NAME);

    let current_contents = std::fs::read_to_string(&server_path).ok();
    if current_contents.as_deref() != Some(SERVER_SCRIPT) {
        std::fs::write(&server_path, SERVER_SCRIPT).map_err(|error| {
            format!(
                "failed to write embedded language server to {}: {error}",
                server_path.display()
            )
        })?;
    }

    Ok(server_path)
}

zed::register_extension!(TrailingSpaceHighlighter);
