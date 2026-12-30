# Lane A: stage and HUD

Spec: [`odd/tasks/lane-a-stage-hud.md`](../../odd/tasks/lane-a-stage-hud.md).

```bash
pnpm install
pnpm --filter @live-presenter/lane-a dev
```

`http://localhost:5173/` links to both windows and repeats these steps and keys.

1. Open `http://localhost:5173/hud/` on the laptop, review the content and approve it.
2. Open `http://localhost:5173/stage/` in a second window of the same browser and move it to the projector. It shows a dark waiting screen until the HUD is approved and running.
3. Click back on the HUD. It is the window that listens to the keyboard.

| Key | Action |
| --- | --- |
| `1` to `4` | Jump to a topic |
| `Q` then `1` to `3` | Show a card |
| `→` | Next step, or close the card |
| `Enter`, `PageDown` | Accept the suggestion |
| `Esc` | Cancel the suggestion, or close the card |
| `Z`, `Backspace` | Undo |
| `P` | Pin |

"Plantillas" in the HUD changes the look of the stage. The choice is remembered in that browser.

The "Ensayo" buttons play simulated voice events. To use a real Lane B, set `VITE_LANE_B_URL` to its WebSocket address.

Tests need Node 22.22, 24.15 or newer (`jsdom`).

Shared contract `0.3.0` types and `createWhitelist` come from `@live-presenter/contracts` (`packages/contracts/`).
