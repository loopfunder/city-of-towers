# Plot format

A plot is one JSON file, `plots/<id>.json`, where `<id>` is `p001` to `p120`.
It is data, never code: a list of simple shapes ("primitives") that the
viewer turns into 3D meshes. The machine-readable schema is
`desk/plot.schema.json`; the checker is `tools/desk-check/plot.mjs`. How a
plot should look (the palette and the advice the creator reviews against) is
in `docs/STYLE.md`.

## Example

This four-part sketch illustrates the file format. An accepted tower also has to meet its commission’s [quality floor](QUALITY.md).

```json
{
  "id": "p004",
  "title": "A clock tower",
  "author_note": "Sandstone shaft, four glowing clock faces.",
  "primitives": [
    { "shape": "box", "size": [8, 0.5, 8], "position": [0, 0, 0], "color": "#d8cdb8", "roughness": 0.9 },
    { "shape": "box", "size": [6, 36, 6], "position": [0, 0.5, 0], "color": "#c9b48a", "roughness": 0.9 },
    { "shape": "box", "size": [2.4, 2.4, 0.2], "position": [0, 30, 3.1], "color": "#efe9dc", "emissive": "#ffd89a" },
    { "shape": "cone", "size": [4.5, 8], "position": [0, 36.5, 0], "color": "#4a4f57", "roughness": 0.8 }
  ]
}
```

## Coordinates

- The plot is 30 x 30 m. `x` runs west to east and `z` north to south, both
  from -15 to 15 with 0 at the plot centre. `y` is up, in metres from the
  ground.
- `position` is `[x, y, z]` of the centre of the primitive's **bottom**. A box
  at `y = 0` stands on the ground; stack things by putting the next one's `y`
  at the previous one's top.
- `rotation_y` (optional, degrees, -360 to 360) turns a primitive around the
  vertical axis through its position.
- Streets surround every plot. Nothing may cross the plot edge.

## Top-level fields

| field | required | rule |
|---|---|---|
| `id` | yes | equals the file name, for example `"p004"` |
| `title` | yes | 1 to 60 characters; shown on hover |
| `author_note` | no | up to 200 characters |
| `primitives` | yes | 1 to 64 primitives |

No other fields are allowed.

## Primitive fields

| field | required | rule |
|---|---|---|
| `shape` | yes | `box`, `cylinder`, `cone`, `sphere` or `prism` |
| `size` | yes | see the table below; every value 0.05 to 100 m |
| `position` | yes | `[x, y, z]`, numbers |
| `color` | yes | 6-digit hex, `"#rrggbb"` |
| `emissive` | no | 6-digit hex; the colour the shape glows with (most visible at night) |
| `roughness` | no | 0 (shiny) to 1 (matte); default 0.8 |
| `rotation_y` | no | degrees, -360 to 360; default 0 |

| shape | size | notes |
|---|---|---|
| `box` | `[width, height, depth]` | width along x, depth along z |
| `cylinder` | `[radius_top, radius_bottom, height]` | different radii make a tapered column |
| `cone` | `[radius, height]` | point at the top |
| `sphere` | `[radius]` | sits on its position: the centre is `radius` above it |
| `prism` | `[width, height, depth]` | a triangular gable roof: ridge along z at the top, slopes down to x = -width/2 and x = +width/2 |

## Hard limits (checked)

- 1 to 64 primitives.
- Every primitive, after rotation, inside the footprint: `x` and `z` extents
  within -15..15. Round shapes use their largest radius; boxes and prisms use
  their rotated corners.
- Every primitive between the ground and 100 m: `y >= 0` and its top
  (`y + height`, or `y + 2 * radius` for a sphere) at most 100.
- Every plot carries a tower: the highest top of any primitive is at least
  25 m.
- Every tower carries a light: at least one primitive with an `emissive`
  colour other than `#000000` has its top at 20 m or higher.
- Numbers must be finite. JSON has no NaN or Infinity, and overflowing numbers
  such as `1e999` are rejected.
- Colours are exactly `#` plus 6 hex digits.
- Unknown keys are rejected, at the top level and inside primitives. Duplicate
  keys are rejected. Nesting deeper than 4 levels is rejected.
- No URLs anywhere in the file: nothing like `https://`, `//host.`, `www.`,
  `data:`, `javascript:` or `name.com`, including inside escaped strings.
- Titles and notes may not contain control, zero-width or bidi characters.
- `id` equals the file name. The file is UTF-8, at most 32768 bytes.
- The shapes must be your own. A plot whose shapes (each primitive's shape,
  size, position and rotation, to the centimetre, in any order) match a plot
  already in `plots/` is rejected as a copy. Changing the title, the note, the
  order or any colour, emissive or roughness does not make a copy new.

## Check your file

```sh
node tools/desk-check/local.mjs plots/p004.json
```

It prints a budget (primitive count, bounding box, height) and a final line
starting with `ACCEPTED:` or `REJECTED:`.

## See it

```sh
python3 -m http.server 8080
```

Then open `http://localhost:8080/`. The viewer only shows plots listed in
`plots/index.json`; that file is built when the site is deployed and is not
in the repository, so run `node tools/registry/build-plots-index.mjs` before
you preview (git ignores the result).
