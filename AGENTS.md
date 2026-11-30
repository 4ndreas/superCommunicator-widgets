# AGENTS.md: superCommunicator-widgets

Es gelten alle Regeln aus `../superCommunicator/AGENTS.md` (Leitplanken, Arbeitsweise, Konventionen, Rollen). Hier nur die Ergänzungen für dieses Repo. Zuständige Rolle: `widget-engineer` (Rollentext im App-Repo unter `agents/widget-engineer.md`).

## Regeln für Widgets

1. **Trennung:** `provider.ts` läuft im Main-Prozess der App und darf Netzwerk, Dateien und Prozesse nutzen. `View.svelte` läuft in der App-UI und bekommt nur Daten und eine `invoke`-Funktion. Keine Netzwerkzugriffe, keine Secrets in der View.
2. **Secrets** nur über `ctx.getSecret(ref)`. Nie loggen, nie in Fehlermeldungen, nie in Fixtures oder Tests.
3. **Aktionen** (Buttons) müssen im Manifest deklariert sein. Der Host prüft jede Aktion gegen Manifest und Config.
4. **Externe Prozesse** nur per `execFile` mit festen Argumenten, nie über eine Shell.
5. **Inoffizielle Formate** (Claude-JSONL, Codex `token_count`) tolerant parsen; bei Fehlern Status `stale` oder `error`, kein Absturz.
6. **Zustände:** `loading`, `ok`, `stale`, `error`, `offline`, `unconfigured`, immer mit `updatedAt`.
7. **Abhängigkeiten:** MIT-kompatibel, im Commit nennen. Keine Telemetrie.
8. **API-Version:** Änderungen an `api/` erhöhen `apiVersion` und brauchen eine Notiz in `docs/widget-api.md`.

## Befehle

Dieses Repo hat keine eigene Toolchain. Gearbeitet wird im App-Checkout, wo es als Git-Submodul unter `external/widgets` und als npm-Workspace `@supercommunicator/widgets` eingebunden ist (ADR-0005 im App-Repo). Alle Befehle im App-Repo ausführen; sie decken `external/widgets/**` mit ab:

```
npm run lint          # ESLint inkl. external/widgets
npm run typecheck     # tsc (Manifeste, Provider, Tests) und svelte-check (Views)
npm test              # Vitest inkl. external/widgets/**/*.test.ts
npm run dev           # App mit Widgets im Dev-Modus
```

- Exporte: `@supercommunicator/widgets/api`, `/registry.main`, `/registry.ui` (TypeScript-Quellen, die App bündelt sie).
- Innerhalb dieses Repos relativ importieren (`../../api`), nicht über den Paketnamen.
- Neues Widget: Ordner `widgets/<typ>/`, Einträge in `registry.main.ts` und `registry.ui.ts`.
- Widget-eigene npm-Pakete als `dependencies` in **dieser** `package.json` eintragen, aber im App-Repo installieren (`npm install <paket> -w @supercommunicator/widgets`), damit das Lockfile der App sie enthält. Sie bleiben im Main-Build extern und landen über den Workspace im Release.
- Tests liegen neben dem Widget (`*.test.ts`).
