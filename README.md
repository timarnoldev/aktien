<img src="public/icon.svg" width="64" height="64" alt="">

# Aktien

Börsensimulator als installierbare Web-App: Handeln mit Spielgeld, echten Kursen und Zeitreisen in die Vergangenheit.

- **Live:** aktuelle Kurse, Orders laufen bei geschlossener App weiter und werden beim nächsten Öffnen Kerze für Kerze nachgerechnet.
- **Zeitreise:** an einem früheren Börsentag starten und Tag für Tag vorspulen.
- **Blind-Training:** endlose Runden mit anonymen echten Charts.
- **Handel:** Aktien, ETFs, Krypto, Devisen, Rohstoffe, Indizes; Direktkauf, Long/Short mit Hebel, Optionen (kaufen und schreiben), Sparpläne; Market, Limit, Stop, Stop-Limit, Trailing; Stop-Loss, Gewinnziel, Trailing-Stop.

## Starten

```sh
npm install
npm run dev      # Entwicklung
npm run build && npm start   # Produktion auf http://localhost:4180
npm test
```

Zum Installieren auf dem Handy braucht der Browser HTTPS, zum Beispiel im eigenen Tailnet mit `tailscale serve --bg 4180`. Die Depots hängen an der Adresse, unter der die App geöffnet wird. Eine feste Adresse verwenden oder vorher unter „Mehr“ eine Sicherung anlegen.

## Online

- App: <https://timarnoldev.github.io/aktien/>, wird bei jedem Push auf `main` von GitHub Actions gebaut und veröffentlicht.
- Kurs-Proxy: Vercel-Projekt `aktien-kurse` (`api/`, `server/`), weil Pages keinen Server ausführt. Nach Änderungen daran `npx vercel deploy --prod`.

## Aufbau

- `src/lib/engine.ts` – Rechenkern ohne Netzwerk und DOM, gilt für alle Modi. Annahmen (Spannen, Zinsen, Reihenfolge innerhalb einer Kerze) stehen dort.
- `src/lib/market.ts` – Kurse, Live-Stream, Nachberechnung, Zeitreise.
- `src/lib/state.ts` – Zustand im Local Storage (`aktien.v1`).
- `server/` – statische Dateien und kleiner Proxy zu Yahoo Finance (inoffizielle Schnittstelle, nur für den privaten Gebrauch gedacht).
