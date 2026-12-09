# Gobind AI Live Task Viewer

A mobile-friendly dashboard that starts TinyFish browser automation tasks, streams live events to the browser, and displays a provider-supplied browser preview URL when available.

## Phase 1 features

- Responsive dashboard for Android and desktop browsers
- TinyFish SSE proxy on the server
- Live event timeline
- Browser preview iframe plus open-in-new-tab fallback
- Stop-task endpoint
- Recent task history stored locally in the browser
- API key kept in a server environment variable

## Requirements

- Node.js 20+
- A TinyFish API key

## Run locally

1. Install dependencies: `npm install`
2. Set the environment variable `TINYFISH_API_KEY`
3. Start the server: `npm start`
4. Open `http://localhost:3000`

Linux/macOS:
```bash
export TINYFISH_API_KEY="your-key"
npm start
```

PowerShell:
```powershell
$env:TINYFISH_API_KEY="your-key"
npm start
```

## Deploy

Deploy as a Node.js web service or use the included Dockerfile. Set `TINYFISH_API_KEY` in the hosting provider's private environment/secrets settings. Set `PORT` if required by the host.

## TinyFish API

The server calls `POST https://agent.tinyfish.ai/v1/automation/run-sse` with `X-API-Key` and streams the response through to the dashboard.

## Security notes

- Never commit `.env`, API keys, or credentials.
- Configure the API key only in the hosting provider's secret/environment settings.
- Add authentication and rate limiting before exposing this dashboard publicly.
- Phase 1 does not provide multi-user authentication or persistent server-side task storage.

## Preview limitations

A live preview appears only if TinyFish emits a streaming URL. Some preview URLs may disallow iframe embedding; the dashboard also provides an open-in-new-tab link. Provider preview availability and duration are controlled by TinyFish.

## Roadmap

- Phase 2: multiple concurrent agents, server-side task history and richer result cards
- Phase 3: remote browser sessions and additional browser controls
- Phase 4: production authentication, rate limiting and cloud deployment hardening
