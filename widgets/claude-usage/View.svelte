<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import UsageRows from '../_shared/usage/UsageRows.svelte'
  import { clockTime } from '../_shared/usage/manifest'
  import type { ClaudeUsageConfig, ClaudeUsageData } from './manifest'

  const {
    state: widget,
    config,
    invoke,
  }: WidgetViewProps<ClaudeUsageConfig, ClaudeUsageData> = $props()

  const data = $derived(widget.data)
  const windows = $derived(data?.windows ?? [])
  const setup = $derived(data?.setup ?? null)
  const needsSetup = $derived(widget.status === 'unconfigured' || windows.length === 0)
  let copied = $state(false)
  const web = $derived(config.source === 'claude-ai')
  const lastRun = $derived(web ? null : clockTime(data?.lastRunAt ?? null))
  const loggedOut = $derived(web && data?.loggedIn !== true)
  let busy = $state(false)

  async function act(action: 'login' | 'logout'): Promise<void> {
    busy = true
    try {
      await invoke(action)
    } catch {
      /* the card shows errors via state */
    } finally {
      busy = false
    }
  }

  function selectAll(event: Event): void {
    const el = event.currentTarget
    if (el instanceof HTMLTextAreaElement) el.select()
  }

  async function copy(): Promise<void> {
    if (!setup?.settingsJson) return
    try {
      await navigator.clipboard.writeText(setup.settingsJson)
      copied = true
      setTimeout(() => {
        copied = false
      }, 1500)
    } catch {
      /* clipboard not allowed: the text stays selectable */
    }
  }
</script>

<div class="claude-usage">
  {#if windows.length > 0}
    <UsageRows {windows} />
  {/if}
  {#if web && loggedOut}
    <div class="login">
      <button type="button" class="primary" disabled={busy} onclick={() => act('login')}>
        Bei claude.ai anmelden
      </button>
      <p class="hint">
        Inoffizieller Weg wie im Vorbild-Widget: Die App öffnet claude.ai in einem eigenen Fenster
        und liest danach die Nutzungsseite. Kann jederzeit brechen und verstößt formal gegen die
        Nutzungsbedingungen von claude.ai. Die Anmeldung bleibt in einer eigenen Sitzung der App;
        Cookies verlassen den Hauptprozess nicht und landen nie in Einstellungen oder Export.
      </p>
    </div>
  {:else if web}
    <p class="source">
      claude.ai ·
      <button type="button" class="link" disabled={busy} onclick={() => act('logout')}>
        Abmelden
      </button>
    </p>
  {:else if (data?.source ?? lastRun) !== null}
    <p class="source">
      {[
        data?.source,
        lastRun ? `Statusline zuletzt ${lastRun}` : null,
        data?.limitsPresent === false && windows.length > 0 ? 'letzter Lauf ohne Limits' : null,
        data?.claudeVersion ? `Claude Code ${data.claudeVersion}` : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </p>
  {/if}

  {#if !web && setup && needsSetup}
    <details class="setup" open>
      <summary>Einrichtung</summary>
      {#if setup.settingsJson}
        <ol>
          <li>
            In <code>~/.claude/settings.json</code> diesen Eintrag ergänzen (eine vorhandene
            <code>statusLine</code> ersetzt er):
          </li>
        </ol>
        <textarea
          class="snippet"
          readonly
          rows="6"
          spellcheck="false"
          aria-label="Eintrag für settings.json"
          onfocus={selectAll}>{setup.settingsJson}</textarea
        >
        <div class="actions">
          <button type="button" class="copy" onclick={copy}>
            {copied ? 'Kopiert' : 'Kopieren'}
          </button>
        </div>
      {:else}
        <p class="hint" role="note">
          Der Pfad des Datenordners enthält $ oder ` zusammen mit ', dafür gibt es keinen sicheren
          Befehl. Bitte <code>{setup.scriptPath}</code> in einen Ordner ohne diese Zeichen kopieren
          und dort als <code>node "&lt;Pfad&gt;"</code> in <code>~/.claude/settings.json</code>
          eintragen.
        </p>
      {/if}
      <p class="hint">
        Claude Code neu starten und den Ordner als vertrauenswürdig bestätigen; unten muss eine
        Statuszeile wie "Opus · 5h 12% · 7d 6%" erscheinen. Node.js muss installiert sein. Unter
        Windows nutzt Claude Code Git Bash, sonst PowerShell. Limits liefert Claude Code nur mit
        einem claude.ai Pro- oder Max-Login und erst nach der ersten Antwort einer Sitzung. Bleibt
        die Zeile leer: <code>claude --debug</code> zeigt Fehler des Befehls.
      </p>
    </details>
  {/if}
</div>

<style>
  .login {
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2, 8px);
  }
  .primary {
    align-self: flex-start;
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    border: 0;
    border-radius: var(--sc-radius-pill, 999px);
    padding: 4px var(--sc-space-3, 12px);
    background: var(--sc-teal);
    color: var(--sc-on-teal, var(--sc-text));
    cursor: pointer;
  }
  .link {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .primary:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--sc-focus, var(--sc-text));
    outline-offset: 2px;
  }
  .primary:disabled,
  .link:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .claude-usage {
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2, 8px);
    color: var(--sc-text);
  }
  .source {
    margin: 0;
    font-size: var(--sc-fs-sm, 13px);
    color: var(--sc-text-muted, var(--sc-text));
  }
  .setup summary {
    cursor: pointer;
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .setup ol {
    margin: var(--sc-space-2, 8px) 0;
    padding-left: 1.2em;
  }
  .snippet {
    box-sizing: border-box;
    width: 100%;
    resize: vertical;
    font-family: ui-monospace, monospace;
    font-size: 12px;
    padding: var(--sc-space-2, 8px);
    border: 1px solid var(--sc-line);
    border-radius: 6px;
    background: var(--sc-surface-2, var(--sc-surface));
    color: var(--sc-text);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 4px;
  }
  .copy {
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    border: 0;
    border-radius: var(--sc-radius-pill, 999px);
    padding: 2px var(--sc-space-3, 12px);
    background: var(--sc-teal);
    color: var(--sc-on-teal, var(--sc-text));
    cursor: pointer;
  }
  .copy:focus-visible,
  .snippet:focus-visible {
    outline: 2px solid var(--sc-focus, var(--sc-text));
    outline-offset: 2px;
  }
  .hint {
    margin: var(--sc-space-2, 8px) 0 0;
    font-size: var(--sc-fs-sm, 13px);
    color: var(--sc-text-muted, var(--sc-text));
  }
  code {
    font-size: 0.95em;
  }
</style>
