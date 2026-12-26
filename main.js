"use strict";

let obsidian = null;
try {
  obsidian = require("obsidian");
} catch {
  obsidian = { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, Notice: class {} };
}

const { Plugin, PluginSettingTab, Setting, Notice } = obsidian;

const PRO_BUY_URL = "https://payhip.com/b/v6hQY";

const DEFAULT_SETTINGS = {
  proLicenseKey: "",
  tokenBudget: 16000,
  redactSecrets: true,
  redactPii: true,
  stripFrontmatter: true,
  promptIgnore: "private/\ntemplates/\n*.excalidraw.md",
  promptPreset: "You are a senior research and engineering assistant. Analyze the following Obsidian notes accurately and cite note titles.",
  defaultTag: "project"
};

function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(8, "0");
}

function generateProKey(seed) {
  const s = String(seed || "0001").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4).padEnd(4, "0");
  const sig = fnv1a32(`PERRYZ_PROMPTPACK_V1::${s}`);
  return `PPPRO-${s}-${sig.slice(0, 4)}-${sig.slice(4, 8)}`;
}

function verifyProKey(rawKey) {
  if (!rawKey || typeof rawKey !== "string") return false;
  const k = rawKey.trim().toUpperCase();
  const m = /^PPPRO-([A-Z0-9]{4})-([A-F0-9]{4})-([A-F0-9]{4})$/.exec(k);
  if (!m) return false;
  return generateProKey(m[1]) === k;
}

function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

function cleanObsidianMarkdown(raw, { stripFrontmatter = true } = {}) {
  let out = String(raw || "");
  if (stripFrontmatter) {
    out = out.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  }
  out = out.replace(/%%[\s\S]*?%%/g, "");
  out = out.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  out = out.replace(/\[\[([^\]]+)\]\]/g, "$1");
  out = out.replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

function extractWikilinks(raw) {
  const links = [];
  const seen = new Set();
  const re = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  let m;
  while ((m = re.exec(String(raw || ""))) !== null) {
    const target = m[1].trim();
    if (target && !seen.has(target)) {
      seen.add(target);
      links.push(target);
    }
  }
  return links;
}

function extractNoteTags(raw) {
  const found = new Set();
  const src = String(raw || "");
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src);
  if (fmMatch) {
    const fm = fmMatch[1];
    const inlineArr = /^tags?[ \t]*:[ \t]*\[([^\]]*)\]/im.exec(fm);
    const listBlock = /^tags?[ \t]*:[ \t]*\r?\n((?:[ \t]*-[ \t]*[^\r\n]+\r?\n?)+)/im.exec(fm);
    const singleVal = /^tags?[ \t]*:[ \t]*([^\[\r\n]+)$/im.exec(fm);
    if (inlineArr) {
      inlineArr[1].split(",").forEach((t) => {
        const clean = t.trim().replace(/^["'#]+|["']+$/g, "").toLowerCase();
        if (clean) found.add(clean);
      });
    } else if (listBlock) {
      listBlock[1].split(/\r?\n/).forEach((line) => {
        const item = line.replace(/^[ \t]*-[ \t]*/, "").trim().replace(/^["'#]+|["']+$/g, "").toLowerCase();
        if (item) found.add(item);
      });
    } else if (singleVal) {
      singleVal[1].split(/[\s,]+/).forEach((t) => {
        const clean = t.trim().replace(/^["'#]+|["']+$/g, "").toLowerCase();
        if (clean) found.add(clean);
      });
    }
  }
  const body = src.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");
  const tagRe = /(?:^|[\s(])#([A-Za-z0-9_/-]+)/g;
  let m;
  while ((m = tagRe.exec(body)) !== null) {
    found.add(m[1].toLowerCase());
  }
  return Array.from(found);
}

function parseIgnoreRules(raw) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

function matchesIgnore(relPath, rules) {
  const norm = String(relPath || "").replace(/\\/g, "/");
  for (const raw of rules) {
    const r = raw.replace(/^\.?\//, "").replace(/\/+$/, "");
    if (!r) continue;
    if (r.startsWith("*.")) {
      if (norm.toLowerCase().endsWith(r.slice(1).toLowerCase())) return true;
    } else if (norm === r || norm.startsWith(r + "/") || norm.includes("/" + r + "/")) {
      return true;
    }
  }
  return false;
}

const SECRET_RULES = [
  { name: "PEM_PRIVATE_KEY", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  { name: "AWS_ACCESS_KEY", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: "GITHUB_TOKEN", re: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g },
  { name: "API_SK_KEY", re: /\b(?:sk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}|pk_(?:live|test)_[A-Za-z0-9]{20,})\b/g },
  { name: "BEARER_TOKEN", re: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi },
  { name: "JWT_TOKEN", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: "ENV_SECRET", re: /(\b[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY)\b\s*[:=]\s*["']?)([^\s"'`#]{8,})(["']?)/gi }
];

const PII_RULES = [
  { name: "EMAIL", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { name: "PHONE", re: /(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g }
];

function redactContent(text, { redactSecrets = true, redactPii = false } = {}) {
  let out = String(text || "");
  let redactedCount = 0;

  if (redactSecrets) {
    for (const rule of SECRET_RULES) {
      if (rule.name === "ENV_SECRET") {
        out = out.replace(rule.re, (full, prefix, val, suffix) => {
          if (/^\[REDACTED|^example|^placeholder/i.test(val)) return full;
          redactedCount++;
          return `${prefix}[REDACTED_SECRET]${suffix}`;
        });
      } else {
        out = out.replace(rule.re, () => {
          redactedCount++;
          return "[REDACTED_SECRET]";
        });
      }
    }
  }

  if (redactPii) {
    for (const rule of PII_RULES) {
      out = out.replace(rule.re, () => {
        redactedCount++;
        return `[REDACTED_${rule.name}]`;
      });
    }
  }

  return { text: out, redactedCount };
}

function buildPromptBundle(notes, opts = {}) {
  const {
    stripFrontmatter = true,
    redactSecrets = false,
    redactPii = false,
    tokenBudget = 0,
    promptPreset = "",
    ignoreRules = []
  } = opts;

  const headerParts = [];
  if (promptPreset && promptPreset.trim()) {
    headerParts.push(`# System Prompt\n\n${promptPreset.trim()}`);
  }
  const sections = [];
  let totalRedacted = 0;
  let includedCount = 0;
  let trimmedCount = 0;
  let currentTokens = estimateTokens(headerParts.join("\n\n"));

  for (const note of notes) {
    if (matchesIgnore(note.path, ignoreRules)) continue;
    const cleaned = cleanObsidianMarkdown(note.content, { stripFrontmatter });
    const red = redactContent(cleaned, { redactSecrets, redactPii });
    const block = `## Note: ${note.title}\nPath: ${note.path}\n\n${red.text}`;
    const blockTokens = estimateTokens(block);

    if (tokenBudget > 0 && includedCount > 0 && currentTokens + blockTokens > tokenBudget) {
      trimmedCount++;
      continue;
    }

    sections.push(block);
    totalRedacted += red.redactedCount;
    currentTokens += blockTokens;
    includedCount++;
  }

  const output = [...headerParts, ...sections].join("\n\n---\n\n");
  return {
    output,
    includedCount,
    trimmedCount,
    redactedCount: totalRedacted,
    estimatedTokens: estimateTokens(output)
  };
}

async function copyToClipboardSafe(text) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

class PromptPackVaultPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.addCommand({
      id: "copy-active-and-linked-free",
      name: "Copy Active Note + Linked Notes (Free)",
      callback: () => this.exportActiveAndLinked()
    });

    this.addCommand({
      id: "export-active-folder-pro",
      name: "Export Active Folder with Token Budget & Redaction (Pro)",
      callback: () => this.exportActiveFolderPro()
    });

    this.addCommand({
      id: "export-by-tag-pro",
      name: "Export Notes by #Tag with Token Budget & Redaction (Pro)",
      callback: () => this.exportByTagPro()
    });

    this.addSettingTab(new PromptPackVaultSettingTab(this.app, this));
  }

  isProActive() {
    return verifyProKey(this.settings.proLicenseKey);
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async exportActiveAndLinked() {
    const active = this.app.workspace.getActiveFile();
    if (!active) {
      new Notice("PromptPack Vault: Open a Markdown note first.");
      return;
    }
    const raw = await this.app.vault.cachedRead(active);
    const notes = [{ title: active.basename, path: active.path, content: raw }];
    const links = extractWikilinks(raw);
    for (const target of links) {
      const dest = this.app.metadataCache.getFirstLinkpathDest(target, active.path);
      if (dest && dest.extension === "md" && !notes.some((n) => n.path === dest.path)) {
        const linkedRaw = await this.app.vault.cachedRead(dest);
        notes.push({ title: dest.basename, path: dest.path, content: linkedRaw });
      }
    }

    const res = buildPromptBundle(notes, {
      stripFrontmatter: this.settings.stripFrontmatter,
      redactSecrets: false,
      redactPii: false,
      tokenBudget: 0
    });

    const copied = await copyToClipboardSafe(res.output);
    if (!copied) {
      new Notice("PromptPack Vault: Clipboard access failed. Check OS/Obsidian permissions.");
      return;
    }
    new Notice(`PromptPack Vault: Copied ${res.includedCount} note(s) (~${res.estimatedTokens.toLocaleString()} tokens).`);
  }

  async exportActiveFolderPro() {
    if (!this.isProActive()) {
      new Notice("PromptPack Vault Pro ($19 one-time offline key): Batch folder export, token budget & secret redaction require a Pro key. Open Settings -> PromptPack Vault.");
      return;
    }
    const active = this.app.workspace.getActiveFile();
    if (!active || !active.parent) {
      new Notice("PromptPack Vault: Open a note inside the target folder first.");
      return;
    }
    const folderPrefix = active.parent.path ? active.parent.path + "/" : "";
    const mdFiles = this.app.vault.getMarkdownFiles().filter((f) =>
      folderPrefix ? f.path.startsWith(folderPrefix) : !f.path.includes("/")
    );
    const notes = [];
    for (const f of mdFiles) {
      notes.push({ title: f.basename, path: f.path, content: await this.app.vault.cachedRead(f) });
    }
    await this.finishProExport(notes, "folder");
  }

  async exportByTagPro() {
    if (!this.isProActive()) {
      new Notice("PromptPack Vault Pro ($19 one-time offline key): #Tag batch export & secret redaction require a Pro key. Open Settings -> PromptPack Vault.");
      return;
    }
    const wantTag = String(this.settings.defaultTag || "").replace(/^#/, "").trim().toLowerCase();
    if (!wantTag) {
      new Notice("PromptPack Vault: Set a target #tag in plugin settings first.");
      return;
    }
    const mdFiles = this.app.vault.getMarkdownFiles();
    const notes = [];
    for (const f of mdFiles) {
      const content = await this.app.vault.cachedRead(f);
      if (extractNoteTags(content).includes(wantTag)) {
        notes.push({ title: f.basename, path: f.path, content });
      }
    }
    if (!notes.length) {
      new Notice(`PromptPack Vault: No notes found with #${wantTag}.`);
      return;
    }
    await this.finishProExport(notes, `#${wantTag}`);
  }

  async finishProExport(notes, scopeLabel) {
    const res = buildPromptBundle(notes, {
      stripFrontmatter: this.settings.stripFrontmatter,
      redactSecrets: this.settings.redactSecrets,
      redactPii: this.settings.redactPii,
      tokenBudget: Number(this.settings.tokenBudget) || 0,
      promptPreset: this.settings.promptPreset,
      ignoreRules: parseIgnoreRules(this.settings.promptIgnore)
    });
    const copied = await copyToClipboardSafe(res.output);
    if (!copied) {
      new Notice("PromptPack Vault: Clipboard write failed.");
      return;
    }
    const trimNote = res.trimmedCount > 0 ? `, ${res.trimmedCount} trimmed by budget` : "";
    new Notice(`PromptPack Vault Pro: Copied ${res.includedCount} note(s) from ${scopeLabel} (~${res.estimatedTokens.toLocaleString()} tokens, ${res.redactedCount} redacted${trimNote}).`);
  }
}

class PromptPackVaultSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("PromptPack Vault").setHeading();

    const noteEl = containerEl.createEl("p", {
      cls: "ppv-setting-note",
      text: "100% offline. Free core bundles active + linked notes. Optional Pro ($19 one-time offline key, also unlocks PromptPack for VS Code) adds batch folder/#tag export, token budgeting, and local secret redaction."
    });
    noteEl.createEl("br");
    const link = noteEl.createEl("a", {
      text: "Get One-Time $19 Offline Pro Key on Payhip",
      href: PRO_BUY_URL
    });
    link.setAttr("target", "_blank");
    link.setAttr("rel", "noopener noreferrer");

    const statusDesc = (active) =>
      active
        ? "Status: Pro Active (Offline Verified). Works across both Obsidian and VS Code."
        : "Status: Free Mode. Paste your PPPRO-XXXX-XXXX-XXXX key to unlock Pro offline.";

    const proSetting = new Setting(containerEl)
      .setName("Offline Pro License Key")
      .setDesc(statusDesc(this.plugin.isProActive()))
      .addText((text) =>
        text
          .setPlaceholder("PPPRO-XXXX-XXXX-XXXX")
          .setValue(this.plugin.settings.proLicenseKey)
          .onChange(async (value) => {
            this.plugin.settings.proLicenseKey = value.trim();
            await this.plugin.saveSettings();
            proSetting.setDesc(statusDesc(this.plugin.isProActive()));
          })
      );

    new Setting(containerEl).setName("Export & Privacy Options").setHeading();

    new Setting(containerEl)
      .setName("Strip YAML Frontmatter")
      .setDesc("Remove frontmatter metadata blocks when bundling notes into prompts.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.stripFrontmatter).onChange(async (value) => {
          this.plugin.settings.stripFrontmatter = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Token Budget Cap (Pro)")
      .setDesc("Maximum estimated tokens per batch export (0 = unlimited).")
      .addText((text) =>
        text
          .setPlaceholder("16000")
          .setValue(String(this.plugin.settings.tokenBudget))
          .onChange(async (value) => {
            const n = parseInt(value, 10);
            this.plugin.settings.tokenBudget = Number.isFinite(n) && n >= 0 ? n : 16000;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Redact API Keys & Secrets (Pro)")
      .setDesc("Automatically replace AWS, OpenAI/Anthropic, GitHub, Bearer, JWT, PEM, and .env secrets locally.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.redactSecrets).onChange(async (value) => {
          this.plugin.settings.redactSecrets = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Redact Email & Phone PII (Pro)")
      .setDesc("Mask email addresses and phone numbers before copying to clipboard.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.redactPii).onChange(async (value) => {
          this.plugin.settings.redactPii = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Default Target #Tag (Pro)")
      .setDesc("Tag used by the 'Export Notes by #Tag' command (without #).")
      .addText((text) =>
        text
          .setPlaceholder("project")
          .setValue(this.plugin.settings.defaultTag)
          .onChange(async (value) => {
            this.plugin.settings.defaultTag = value.replace(/^#/, "").trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(".promptignore Rules (Pro)")
      .setDesc("One path prefix or *.ext pattern per line to exclude from batch exports.")
      .addTextArea((ta) =>
        ta
          .setPlaceholder("private/\ntemplates/")
          .setValue(this.plugin.settings.promptIgnore)
          .onChange(async (value) => {
            this.plugin.settings.promptIgnore = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("System Prompt Preset (Pro)")
      .setDesc("Optional instruction header prepended to batch exports.")
      .addTextArea((ta) =>
        ta
          .setValue(this.plugin.settings.promptPreset)
          .onChange(async (value) => {
            this.plugin.settings.promptPreset = value;
            await this.plugin.saveSettings();
          })
      );
  }
}

module.exports = PromptPackVaultPlugin;
module.exports.default = PromptPackVaultPlugin;
module.exports._internals = {
  generateProKey,
  verifyProKey,
  estimateTokens,
  cleanObsidianMarkdown,
  extractWikilinks,
  extractNoteTags,
  parseIgnoreRules,
  matchesIgnore,
  redactContent,
  buildPromptBundle
};
