# CineHub

A cinematic, browser-based movie and TV discovery and streaming interface. CineHub brings movie and TV browsing, title details, episode navigation, watchlist tools, and available playback sources into one responsive website.

## Live Website

**[Open CineHub](https://sarker908.github.io/cinehubott/)**

## Features

- Browse movies and TV series.
- Search across movies, TV shows, and people.
- View title information, posters, backdrops, cast, and related details.
- Explore streaming-service filters.
- Open detailed movie and TV show views.
- Browse seasons and episodes, with previous/next episode navigation.
- Choose from available embedded playback sources.
- Use the watchlist and continue-watching features.
- Responsive layout for desktop and mobile screens.
- Remember selected preferences locally in the browser.

## Tech Stack

- HTML5
- CSS3
- Vanilla JavaScript
- [The Movie Database (TMDB) API](https://developer.themoviedb.org/docs)
- [HLS.js](https://github.com/video-dev/hls.js)
- GitHub Pages

## Project Structure

| File | Purpose |
| --- | --- |
| `index.html` | Main page structure and external library setup |
| `styles.css` | Layout, responsive styling, and visual design |
| `script.js` | TMDB data, search, browsing, filters, and interface logic |
| `cinehub-player.js` | Playback interface and player functionality |
| `direct-streaming.js` | Direct playback source handling |

## Run Locally

Because CineHub is a static website, you can run it with a local development server.

1. Clone the repository:
   ```bash
   git clone https://github.com/sarker908/cinehubott.git
   ```
2. Open the project folder:
   ```bash
   cd cinehubott
   ```
3. Start a local server. For example, with the VS Code Live Server extension, right-click `index.html` and select **Open with Live Server**.

You can also use any other static HTTP server.

## API Configuration

CineHub uses TMDB for movie and TV metadata. The current frontend configuration is in `script.js`. If you fork this project, use your own TMDB API key and update the `API_KEY` value there.

A browser-based application cannot keep a client-side API key secret. Use appropriate restrictions and usage monitoring for your own key. Do not commit private server credentials or other secrets.

## Streaming Sources and Content

Playback sources may be provided by third-party services and are outside the control of this repository. Their availability, quality, legality, and privacy practices can change without notice. CineHub does not host video files. Only access content that you are authorized to view and comply with the laws and terms applicable in your location.

## Credits

- Movie and TV metadata is provided by [TMDB](https://www.themoviedb.org/).
- Playback support uses [HLS.js](https://github.com/video-dev/hls.js).

This project uses the TMDB API but is not endorsed or certified by TMDB.

## License

No license file is currently included in this repository. Unless a license is added, the repository's contents remain subject to the default copyright rules.
