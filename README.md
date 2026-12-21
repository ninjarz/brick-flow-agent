# Brick Flow Agent

A 3D brick-building workspace in your browser. Open a model and make it your own, build from scratch, or start with a prompt or reference image.

**[Open the live demo](https://ninjarz.github.io/brick-flow-agent/)** · [Chinese README](docs/README_zh.md)

| Preview | Play in your browser |
| --- | --- |
| [<img src="preview/castle-siege.gif" width="420" alt="Red troops storm the blue castle">](https://ninjarz.github.io/brick-flow-agent/?scenario=scenario-castle-siege) | **[Grand Castle Siege](https://ninjarz.github.io/brick-flow-agent/?scenario=scenario-castle-siege)**<br>Watch 200 units fight at the gates and along the ramparts. |
| [<img src="preview/journey-west-long-road.gif" width="420" alt="The pilgrimage route and the opening scene">](https://ninjarz.github.io/brick-flow-agent/?scenario=scenario-journey-west-long-road) | **[Journey to the West: The Long Road](https://ninjarz.github.io/brick-flow-agent/?scenario=scenario-journey-west-long-road)**<br>Zoom from the full route to the pilgrims as they set out. |
| [<img src="preview/hogwarts/castle.webp" width="420" alt="Hogwarts Castle model">](https://ninjarz.github.io/brick-flow-agent/?asset=finished-lego-71043) | **[LEGO 71043 Hogwarts Castle](https://ninjarz.github.io/brick-flow-agent/?asset=finished-lego-71043)**<br>Explore all 6,025 editable pieces. |

## Try it in the browser

1. **Explore a model.** Open Hogwarts Castle or another model from the Asset Library, then rotate the view and edit individual pieces.
2. **Follow the build.** Open the Build Manual to step through assembly, or use the Stability Lab to see how a structure responds to wind, heavy rain, and earthquakes.
3. **Make something of your own.** Build with LEGO-compatible parts or Minecraft-style blocks, import a JSON, LDraw/MPD, or OBJ file, or generate a starting point from an idea or image.

<p align="center">
  <img src="preview/hogwarts/hall-interior.webp" alt="Inside Hogwarts Castle's Great Hall" width="47%">
  <img src="preview/build-manual.png" alt="Build Manual showing an assembly step" width="47%">
</p>

The editor and built-in models are ready to use without an account or API key. For optional AI generation, open **Config** and enter your OpenAI-compatible endpoint, model name, and API key. In browser-direct mode, the app sends your prompts and any attached reference image to the endpoint you configure.

## Build from a recipe

Preview and insert a building from the architecture tab in the Asset Library. For supported text-only requests, LEGO agentic mode can choose a recipe and let the local compiler assemble it, instead of asking the model for each brick placement. The same catalog is available over [local stdio MCP](ARCHITECTURE_MCP.md).

## Watch a build take shape

![Full editor view as a woodland cabin is assembled from a prompt, from the foundation through the walls, roof, and trees](preview/woodland-cabin-build.gif)

This shortened recording uses simulated model responses. The app compiles and validates all 397 pieces through its step-by-step building workflow.

## Run locally

Install Git and Node.js 20 or later, which includes npm. Run these commands in a terminal:

```bash
git clone https://github.com/ninjarz/brick-flow-agent.git
cd brick-flow-agent
npm ci
npm run dev
```

`npm ci` installs the dependencies pinned in `package-lock.json`. For this setup, run it once before starting the server.

1. Open the URL printed by Vite, usually [http://localhost:5173/brick-flow-agent/](http://localhost:5173/brick-flow-agent/). Vite may choose another port if 5173 is in use.
2. Open **Asset Library** to load a model, or use **Config** to set up optional AI generation.
3. Keep the terminal open while you use the app. Press `Ctrl+C` to stop the server. To start it again, run `npm run dev` from the `brick-flow-agent` directory.

To preview a production build locally, run `npm run build` followed by `npm run preview`, then open the printed URL. The static site files are in `dist/`. Before opening a pull request, run `npm run verify:release`.

## Learn more

[LEGO replica sources and verification](docs/lego-replicas.md) · [Stability model](docs/STABILITY_MODEL.md) · [Report an issue](https://github.com/ninjarz/brick-flow-agent/issues)

Part geometry and color references come from [LDraw](https://ldraw.org/) and [Rebrickable](https://rebrickable.com/downloads/).
