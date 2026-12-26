# PromptPack Vault — Obsidian-to-LLM Context Bundler & Secret Redactor

![PromptPack Vault Before and After Demo](https://zhangperry.github.io/ai-micro-tools/assets/demo_obsidian_promptpack_1280x800.png)

> **Optional Payments Disclosure (Obsidian Community Policy)**:
> PromptPack Vault is 100% open-source (MIT) and runs completely offline with **zero network calls, zero telemetry, and zero account login**. The core active-note + linked-note AI context bundler and token estimator are **free forever**. An optional one-time offline Pro license key (`$19`, zero subscription) unlocks batch folder/tag bundling with token budgets, automatic local secret & PII redaction, `.promptignore` rules, and reusable prompt templates.

## Why PromptPack Vault?

Copying multiple Obsidian notes into Claude, ChatGPT, or Gemini manually wastes time, blows past context limits, and risks leaking API keys or private details.

### Free Forever Core
- **1-Click Active Note + 1st-Level `[[Wikilinks]]` Bundler**: Cleanly strips Obsidian comments and noisy frontmatter, follows 1st-level `[[wikilinks]]`, and copies a structured Markdown prompt straight to your clipboard.
- **Instant Token Estimator**: Displays exact note count and estimated token budget on every copy.
- **Desktop & Mobile Compatible**: Works on Obsidian Desktop and Mobile (`isDesktopOnly: false`).

### Optional Lifetime Pro (`$19` One-Time Offline Key — Works Across Both Obsidian & VS Code)
- **Batch Folder & `#tag` Bundler + Token Budget Trimming**: Export an entire folder or every note matching a tag (including YAML frontmatter tags) with automatic token-budget capping so you never overflow context limits.
- **Local Secret & PII Redactor**: Masks OpenAI/Anthropic/Stripe keys (`sk-...`), AWS keys (`AKIA...`), GitHub PATs (`ghp_...` / `github_pat_...`), Bearer tokens, PEM private keys, `.env` secrets, email addresses, and phone numbers into `[REDACTED]` before copying.
- **Custom `.promptignore` & Reusable Prompt Presets**: Exclude private folders or files and wrap exported notes in your preferred system prompt template.
- **Dual-App Value**: One `$19` offline key (`PPPRO-XXXX-XXXX-XXXX`) unlocks Pro in both **PromptPack Vault (Obsidian)** and **PromptPack (VS Code)** -> [Get Lifetime Offline Pro Key on Payhip (`$19`)](https://payhip.com/b/v6hQY).

## Commands
1. `PromptPack Vault: Copy Active Note + Linked Notes (Free)`
2. `PromptPack Vault: Export Active Folder with Token Budget & Redaction (Pro)`
3. `PromptPack Vault: Export Notes by #Tag with Token Budget & Redaction (Pro)`

## Privacy & Security
- **100% Local & Offline**: Zero remote HTTP requests, zero analytics, zero external servers. Your vault never leaves your device.

## Support
Questions or feedback? Contact **PerryZ Studio** at `perryzhang6006@gmail.com`.
