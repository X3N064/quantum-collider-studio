# GitHub Upload Guide

## Create a new repository and push

```bash
git init
git add .
git commit -m "Initial release: Quantum Collider Studio"
git branch -M main
git remote add origin https://github.com/<your-username>/quantum-collider-studio.git
git push -u origin main
```

## Run locally as a browser app

```bash
python3 -m http.server 5173
```

Open `http://localhost:5173`.

## Run locally as an Electron app

```bash
npm install
npm start
```

## Publish with GitHub Pages

1. Open the repository on GitHub.
2. Go to `Settings` → `Pages`.
3. Select the `main` branch and `/root` folder.
4. Save. GitHub will provide the public Pages URL.
