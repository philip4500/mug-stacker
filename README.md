# Mug Stacker

Design a 3D-printable spacer that lets your mugs stack safely.

**[Open the tool](https://philip4500.github.io/mug-stacker/)**

- Set the inside diameter of the mug opening and the outside diameter of the foot, or start from a listed size.
- Pick a cut-out, or upload your own DXF or SVG. It is centred automatically, and you can resize, rotate, move and mirror it.
- Loose pieces inside a cut-out are tied to the rim with bridges, and features that are too thin to print are flagged.
- Preview the spacer between two mugs, print a quick fit-test ring, and share a design as a link.
- Export STL, 3MF or STEP.

Everything runs in the browser. Uploaded files never leave your device. The page uses [GoatCounter](https://www.goatcounter.com) for anonymous visit counts without cookies.

## Sizes

The default size is modelled on a spacer for the 0.3 l Arabia Moomin mug. The other listed sizes are approximate starting points, so measure your own mug. This project is not affiliated with Arabia or Moomin Characters.

## Printing

Print as exported, flat side down, without supports. 0.2 mm layers work well.

## Development

Plain HTML, CSS and JavaScript, with no build step:

```bash
python3 -m http.server
```

Libraries in `vendor/`: [three.js](https://threejs.org) (MIT), [earcut](https://github.com/mapbox/earcut) (ISC) and [Clipper](http://www.angusj.com) / clipper-lib (Boost 1.0).

## License

MIT for the code in this repository.
