# Molecule ID Labeller

Interactive 3D molecular dynamics `.xyz` and `.extxyz` workstation for atom-by-atom molecule ID assignment, periodic image visualization, formula rule validation, and lossless coordinate export. Runs 100% locally with bundled fonts, zero external API calls, and offline persistence via IndexedDB.

## Install & Run Offline via Terminal (GitHub)

Requires **Node.js 20+** and **npm** (or equivalent). Network access is only needed once to clone and install dependencies.

```bash
# 1. Clone the repository from GitHub
git clone <your-github-repo-url> molecule-id-labeller
cd molecule-id-labeller

# 2. Install dependencies once while online
npm install

# 3. Build the self-contained offline production bundle
npm run build
```

### Launching Anytime Offline

After step 3, you can disconnect from the internet and launch the workstation locally:

```bash
npm run start:offline
```

This serves the compiled production app and Workbox Service Worker locally at `http://127.0.0.1:4173` and opens your browser. To serve without auto-opening a browser window, run:

```bash
npm run preview
```

### Optional Desktop / Mobile App Installation

Because `localhost` (`127.0.0.1`) is treated as a secure PWA context by modern browsers, you can click **Install App** in the top toolbar (or use **Share -> Add to Home Screen** on iOS Safari) to pin Molecule ID Labeller as a standalone offline window.

## Updating Later Without Interrupting Work

When you pull newer commits and rebuild (`git pull && npm install && npm run build`), or when a hosted build updates upon reconnecting:

- New assets download quietly in the background.
- An **Update available** prompt lets you choose **Reload to Update** or **Later**, protecting active 3D selections until you are ready.

## Offline Capabilities

- **Self-Hosted Typography**: `Plus Jakarta Sans` and `IBM Plex Mono` fonts are bundled directly inside the build with zero CDN requests.
- **Workbox Service Worker Precache**: Caches the HTML shell, JavaScript/Three.js modules, stylesheets, icons, and local `.woff2` fonts for full offline reloads.
- **Local Storage & Portable Exports**: Work auto-saves continuously in browser IndexedDB (`navigator.storage.persist()`), alongside client-side `.xyz` / `.extxyz` file import/export and `.json` progress backups.
- **Built-In Sample Data**: Includes a client-side 512-atom Urea lattice sample ready to test offline immediately.

## Verification Commands

```bash
# Run TypeScript checks
npm run lint

# Run unit tests
npm test
```
