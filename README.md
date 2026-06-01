# Quantum Collider Studio

Quantum Collider Studio is a dark-mode Web/Electron event-display app for interactive atom, ion, and nuclear-collision experiments. It is designed to feel like a modern detector-control and analysis console: users can create two atoms or ions, configure beam energy and geometry, play the collision frame by frame, inspect generated tracks, view live metrics, and export experiment data.

> This is an educational and UI-prototyping simulator, not a validated research solver. It is useful for intuition, demonstrations, and interface design. For publication-grade simulation, use validated tools such as Geant4, FLUKA, ROOT, SRIM, PIC/MD solvers, or dedicated nuclear-reaction codes.

## Highlights

- Real-element presets for atomic number, approximate mass number, shell display, and first-ionization context.
- Custom atom/ion creation with user-controlled proton, neutron, and electron counts.
- Mach-speed mode and accelerator-style MeV/u beam-energy mode.
- Adjustable impact parameter, observation axis, frame count, playback speed, and particle-density budget.
- Three.js 3D detector chamber with nuclei, nucleons, electron shells, fields, trails, radiation, fragments, and heavy-ion fireball-style events.
- Frame-by-frame timeline scrubber with live observables.
- Chart.js metric panels for kinetic energy, Coulomb potential, internuclear distance, ionization, and temperature estimates.
- Export tools for CSV frame data, Markdown reports, and PNG snapshots.
- Electron desktop wrapper included.

## Quick Start: Browser

```bash
git clone <your-repo-url>
cd quantum-collider-studio
python3 -m http.server 5173
```

Open:

```text
http://localhost:5173
```

A local server is recommended because the app uses ES modules and an import map.

## Quick Start: Electron

```bash
git clone <your-repo-url>
cd quantum-collider-studio
npm install
npm start
```

The first run needs internet access because Three.js and Chart.js are loaded from CDN. To make the app fully offline, vendor those files into a local `vendor/` directory and update the import map in `index.html`.

## GitHub Pages

This project can be hosted as a static site. Push the repository to GitHub, then enable GitHub Pages for the repository root or the branch/folder of your choice. The entry point is `index.html`.

## Controls

1. Choose Atom A and Atom B from real-element presets, or directly edit `Z`, `N`, and `e⁻`.
2. Select `Mach / m·s⁻¹` or `Accelerator MeV/u` mode.
3. Adjust impact parameter, frame count, playback speed, particle density, detector visibility, field overlays, and tunneling estimate.
4. Press `Run`, then use the timeline scrubber or frame-step buttons.
5. Export CSV, Markdown report, or PNG snapshot from the Graphs/Data panel.

## Physics Model

The simulation uses simplified semi-classical approximations:

- Nuclear radius approximation: `R = r0 A^(1/3)`, with `r0 ≈ 1.2 fm`.
- Coulomb barrier approximation: `V ≈ 1.44 Z1 Z2 / (R1 + R2) MeV`.
- Semi-empirical mass formula for rough binding-energy and Q-value estimates.
- Representative first-ionization energies, plus a fallback model for heavy or synthetic elements.
- Heuristic electron stripping, scattering, fusion-channel selection, fragmentation, decay, and tunneling estimates.
- Visual detector response and particle tracks are stylized event-display graphics, not detector-reconstruction outputs.

## Built-in Presets

- `Mach 2 H–H`: low-energy hydrogen collision / scattering demonstration.
- `D–T`: deuterium-tritium fusion channel visualization.
- `C–O`: light-nucleus collision scenario.
- `Pb–Pb`: high-energy heavy-ion fireball-style event display.
- `Fe²⁶⁺ + O⁸⁺`: highly ionized collision scenario.

## Project Structure

```text
.
├── index.html          # Main UI
├── app.js              # Simulation engine, rendering, charts, exports
├── elements.js         # Element table, shell helpers, ionization fallback
├── styles.css          # Dark-mode responsive UI
├── main.js             # Electron main process
├── package.json        # Electron/http-server scripts
├── REFERENCES.md       # Physics and software reference notes
├── LICENSE             # MIT license
└── .gitignore
```

## Limitations

Quantum Collider Studio does not calculate real reaction cross sections, microscopic quantum many-body dynamics, plasma kinetics, QCD showering, or detector-response reconstruction. Treat numerical values as rough explanatory estimates. The graphics intentionally exaggerate nuclear and electronic length scales so the event remains understandable on screen.

## License

MIT
