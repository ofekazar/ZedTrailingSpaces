# Trailing Space Highlighter

A Zed extension that starts a tiny language server to mark trailing spaces and tabs with semantic tokens.

This project is related to [zed-industries/zed#5237](https://github.com/zed-industries/zed/issues/5237), a feature request for native trailing-whitespace highlighting in Zed.

## Important Limitation

This is a workaround, not an ideal implementation.

VS Code trailing-space extensions can use native editor decorations: they scan the text in the extension host and then call the editor's decoration API to paint ranges directly. That path is fast because it is part of the editor UI update flow.

Zed extensions currently do not expose a native API for painting arbitrary editor ranges. This extension therefore runs a separate language server and reports trailing spaces as semantic tokens. That means every highlight update has to travel through the LSP/semantic-token pipeline before Zed can repaint it.

That is a poor fit for trailing whitespace. The feature is visually simple and should ideally be rendered by the editor itself while it lays out each line. Running it as an LSP makes it slower, more indirect, and vulnerable to delays from other language servers in the same buffer. In large Python files, for example, basedpyright and Ruff can already be doing expensive work, and the trailing-space highlight may appear late even though this extension's own scanner is small.

This works well enough for relatively small projects, but it may become frustrating in larger files or projects with heavy language servers. If Zed gains native editor decorations or built-in trailing-whitespace highlighting, that would be the better solution.

## Install Locally

1. Open Zed.
2. Run `zed: install dev extension`.
3. Select this directory.

## Required Zed Settings

Zed needs semantic tokens enabled, and it needs one rule that maps this extension's token to the requested background color:

```json
{
  "semantic_tokens": "combined",
  "global_lsp_settings": {
    "semantic_token_rules": [
      {
        "token_type": "trailingWhitespace",
        "background_color": "#661818"
      }
    ]
  }
}
```

If you have per-language `language_servers` overrides, make sure they include this server and the rest of your normal servers:

```json
{
  "languages": {
    "Rust": {
      "language_servers": ["trailing-space-highlighter", "..."]
    }
  }
}
```

## Development

Run the scanner and protocol tests:

```sh
npm test
```

Check the Rust wrapper against Zed's WASM target:

```sh
cargo check --locked --target wasm32-wasip2
```

Rebuild the dev-extension artifact after changing Rust or the embedded language server:

```sh
npm run build:extension
```
