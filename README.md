# Squeezy Chicken

A squeaky rubber chicken you can squeeze in the browser. It screams like the real one, which is the problem.

**[Squeeze it here](https://goodboydigital.github.io/squeezy-chicken/)**, with the sound on.

[![The real chicken in a hand, next to the one in the browser](public/side-by-side.jpg)](https://goodboydigital.github.io/squeezy-chicken/real-chicken.mp4)

The one on the left is [the real chicken](https://goodboydigital.github.io/squeezy-chicken/real-chicken.mp4) this was made from. The shape was measured off that video and the sounds were cut from it.

Made with [PixiJS](https://pixijs.com) and [Pixi 3D](https://pixijs.com/3d) (`@pixi/3d`), and built with [Playbot](https://play.bot).

## How to play

- Press it to squeeze, then let go: it screams as the air comes back in and the dent slowly fills.
- Hold for longer or add a second finger to squeeze harder. It screams longer, louder and higher.
- Drag to turn it, or shake it and let the neck and legs flop.
- With a keyboard, hold Space to squeeze and use the arrow keys to turn.

## Run it yourself

You need Node 22.18 or newer.

```sh
npm install
npm run dev      # the toy
npm run build    # a static site in dist/
npm run bake     # rebuild public/chicken.bin and public/studio.hdr after changing tools/
```

WebGL is the default. Add `?webgpu` to the address to draw it with WebGPU.

## How it fits together

| File | What it does |
| --- | --- |
| `tools/shape.ts` | The chicken as distance fields, measured off the video |
| `tools/bake.ts` | Cuts the fields into triangles, sets out the dots and paints the studio light |
| `src/body.ts` | The shader that dents, swells and bends the rubber |
| `src/toy.ts` | The physics: weights on springs, fingers and the air inside |
| `src/skin.ts` | The paint and the soft light in the vinyl |
| `src/squeak.ts` | The voice, driven by the air: a wheeze going out, a scream coming back in |
| `src/hands.ts` | Mouse, touch and keyboard |

## Licence

[MIT](LICENSE)
