# rescosmo

rescosmo is an Indonesian-first AI decision simulator that helps users explore personal decisions through a 3-month timeline, risk analysis, scenario planning, and a light science-inspired cosmic perspective.

The product copy and AI responses intentionally stay in Indonesian because the target users are Indonesian speakers. Technical documentation, project metadata, and internal implementation notes are written in English to keep the repository portfolio-ready.

## Features

- AI-generated decision simulation for the next 3 months
- Best, realistic, and worst-case scenario framing
- Risk breakdown with severity labels
- Tone switching between serious, chill, and subtle dry humor
- Local conversation memory with `localStorage`
- Local fallback response when the Gemini quota is unavailable
- Markdown export for saved reflections

## Tech Stack

- Node.js
- Express
- Gemini API via REST `generateContent`
- Vanilla HTML, CSS, and JavaScript
- Browser `localStorage` for client-side memory

## Project Structure

```text
.
|-- public/
|   |-- app.js        # Client-side state, chat rendering, memory, and export logic
|   |-- index.html    # Indonesian-first app UI
|   `-- styles.css    # Responsive mobile app styling
|-- server.js         # Express API, Gemini request handling, prompt design, fallback logic
|-- package.json
`-- README.md
```

## Prompt Strategy

The prompt is written mostly in English for maintainability, but it explicitly requires Indonesian output. Indonesian examples are kept where they affect tone and wording, such as `kemungkinan`, `bisa jadi`, and `risikonya`.

The app keeps user-facing language in Indonesian while using English for:

- README and portfolio documentation
- technical metadata
- server logs
- internal prompt structure

## Getting Started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a local environment file:

   ```bash
   cp .env.example .env
   ```

3. Add your Gemini API key:

   ```env
   GEMINI_API_KEY=your_gemini_api_key
   GEMINI_MODEL=gemini-2.5-flash
   GEMINI_MAX_OUTPUT_TOKENS=4096
   PORT=3000
   ```

4. Start the server:

   ```bash
   npm start
   ```

5. Open the app:

   ```text
   http://localhost:3000
   ```

## API

### `GET /api/health`

Returns the configured model and whether a Gemini key is available.

### `POST /api/chat`

Generates tone variants for a user decision and returns the selected tone response.

Request body:

```json
{
  "name": "Alya",
  "tone": "chill",
  "message": "Aku mau fokus belajar AI selama 3 bulan.",
  "memory": {
    "summary": "",
    "notes": [],
    "decisions": []
  },
  "messages": []
}
```

## Notes

Without `GEMINI_API_KEY`, the UI still loads, but chat generation returns a setup message. If Gemini quota is exceeded, the server returns a local fallback so the product flow remains usable during demos.
