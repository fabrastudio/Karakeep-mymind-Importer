# mymind to Karakeep Importer

A browser-based tool for importing a mymind export (`cards.csv` and its media files) into Karakeep. It has been tested with Karakeep Cloud at `https://cloud.karakeep.com/api/v1` and is also intended for self-hosted instances.

![mymind to Karakeep Importer screenshot](screenshot.png)

## Project Status

Initially created in August 2025, this project was re-tested and updated in December 2026 for importing photos, PDFs, and GIFs. This repository is no longer actively maintained. Contributions, improvements, and bug fixes via pull requests are welcome.

## Features

- Import links, notes, and media from a mymind export folder, including images, PDFs, GIFs, and videos.
- **Media-only mode and media type filters:** Skip cards without matching media and select which images, PDFs, GIFs, and videos to include.
- **Tag modes:**
  - **Note mode (recommended):** Writes tags as text into the bookmark note, with an optional setting to include the mymind ID.
  - **API mode (experimental):** Creates and attaches Karakeep tags through the API.
  - **Ignore mode:** Skips tags.
- **Retry failed cards:** Load an exported error/import log to retry only cards whose IDs appear in the log.
- **Live local logging:** Run with `npm start` to stream logs to files in `import logs/`. This avoids browser download limits and works in Firefox, Chrome, Safari, and other modern browsers.
- Import validation, progress reporting, configurable request delays, and log export.

## Browser Compatibility

- **Firefox** or **Chrome** are recommended.
- **Safari on macOS** works, but may be less reliable; occasional file-reading or download quirks can occur.

## Quick Start

### Prerequisites

- Node.js
- A running Karakeep instance and an API key with permission to create bookmarks

### Run the importer

1. Open the project directory in a terminal.
2. Start the local server:

   ```sh
   npm start
   ```

3. Open the displayed `http://localhost:...` URL in your browser (default: `http://localhost:3001`).
4. Enter your Karakeep API URL, for example `https://cloud.karakeep.com/api/v1`, and your API key.
5. Select the unzipped mymind export folder containing `cards.csv` and its media files.
6. Click **Run validation** first, then **Start mymind import**.

The importer processes files in your browser and sends API requests directly to the configured Karakeep instance. The local Node server serves the app and receives local log lines; it does not proxy Karakeep API traffic.

## Export Format and Media Matching

See [mymind's official export guide](https://mymind.helpscoutdocs.com/article/18-can-i-export) for instructions on exporting your data.

The CSV header must include these columns:

```text
id;type;title;url;content;note;tags;created
```

The importer expects a `cards.csv` file and associates media with cards by matching the card ID in a media filename or relative path. Multiple matching files can be processed for one card. The maximum file size defaults to 50 MB and can be adjusted in the UI.

### Recommended Settings and Media Tips

- Images, GIFs, and PDFs can be imported together.
- Import videos separately by selecting only **Videos** in the media type filter.
- Not every setting—especially **Tag strategy** and **Media import strategy** options—was re-tested in December 2026. **Automatic (media files are uploaded)** for media import and **Auto** for tag strategy worked reliably and are recommended.

## Known Limitations

- **Video playback/display:** Video files are uploaded and attached to bookmarks, but video playback and display do not yet work properly in Karakeep as of [v0.36.0](https://github.com/karakeep-app/karakeep/releases/tag/v0.36.0).
- **API tag attachment:** API-based tag attachment remains experimental. Note mode is recommended for more reliable imports.
- **Live logging requires the local server:** Start the app with `npm start` for on-disk logs. If `index.html` is opened directly, local log delivery is unavailable; the import continues without it.

## Testing

- `npm run test:api` runs the API integration test using `api-key-test.txt` and the configured API URL. It can create and delete test data in the target instance.
- `npm run test:cloud` runs the cloud smoke test using `api-key-test.txt`. Set `KARAKEEP_BASE_URL` to override its default base URL (`https://cloud.karakeep.app/api/v1`). It uploads an asset and creates temporary bookmark/tag data, so run it only against an instance where test requests are acceptable.

Keep API keys private; do not commit a real credential in `api-key-test.txt`.

## License

MIT
