# Credits & Third-Party Notices

**Midnight Setu** uses zero external 3D models, textures, fonts, or audio files. All vehicles, bridge architecture, skyline geometry, canvas textures, shaders, sound synthesis, icons, and UI elements were created procedurally in code specifically for this project.

## Open-Source Libraries

- **[Three.js](https://threejs.org/)** — MIT License (3D WebGL rendering, `EffectComposer`, `UnrealBloomPass`, `OutputPass`, `PMREMGenerator`).
- **[Socket.IO](https://socket.io/)** — MIT License (real-time WebSocket rooms and state relay).
- **[Vite](https://vite.dev/)** — MIT License (development server and production bundler).
- **[TypeScript](https://www.typescriptlang.org/)** — Apache-2.0 License (strict static typing).
- **[concurrently](https://github.com/open-commands/concurrently)** — MIT License (dev script runner for client + server).
- **[tsx](https://tsx.is/)** — MIT License (TypeScript runtime for local server development).

## Original Assets

- **3D Models**: Procedurally generated in `src/game/carBuilder.ts` and `src/game/world.ts`.
- **Textures & Environment Map**: Procedurally drawn on HTML5 Canvas in `src/game/textures.ts`.
- **Audio & Sound Effects**: Synthesised in real time using the Web Audio API in `src/core/audio.ts`.
- **SVG Icons & Favicon**: Original inline vector markup in `index.html` and `src/ui/ui.ts`.
