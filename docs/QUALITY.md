# Building a tower worth visiting

Start with the street. What happens at the foot of your tower, how does the building change as it rises, and where does the light belong? The ferry study gives someone a place to wait, six treads to climb and a signal to watch. Those choices produce a more legible building than a shaft with a lamp and a row of identical windows.

## What your slot requires

The desk uses the minimums in your item’s `spec.quality`. Each tier also has a point value. Check the illustrated commission for the intended use, site plan and effort estimate.

| Minimum | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Substantial placed parts | 28 | 30 | 44 |
| Different forms | 10 | 14 | 20 |
| Base elevations | 5 | 7 | 10 |
| Plan sites | 3 | 5 | 8 |
| Structural distance from each neighbour | 12% | 16% | 22% |
| Points | 1 | 3 | 6 |

- **Parts** give the tower enough architecture to read from the street. At least one local dimension must span 1 m and a second must span 0.5 m. A sphere’s span is its diameter. Identical placed solids count once after centimetre rounding and equivalent turns. A solid whose bounding box fits strictly inside the six faces of another box contributes nothing. Thin handrails and recessed details are welcome within the 64-primitive allowance.
- **Forms** reward elements with different proportions. A form is a shape and its size parameters rounded to whole metres. For boxes the two horizontal dimensions are sorted. Four identical belfry posts count as four placed parts and one form.
- **Elevations** measure the number of distinct heights where parts begin. **Sites** measure the number of different centres in plan. Snap the bottom y and horizontal x and z coordinates to their nearest 2 m grid lines. Count unique y values for elevations and unique (x,z) pairs for sites. Ten identical windows in one row add only one elevation.
- **Distance** asks how much structure a neighbour could account for. The checker pairs substantial parts one to one by shape, dimensions, bottom height and median horizontal distance to all substantial part centres in its plot, including its own. Each value can differ by 0.55 m plus 12% of the larger value. It tries actual dimensions and a uniform rescaling to the larger of the two median maximum size parameters. It also counts exact shared solids. It takes the highest matched count, divides the unmatched count by the larger part count, and reports the percentage. Two current commissions must meet the larger of their limits. Archived towers contribute their geometry to each new comparison. Changing a name, colour, part order or the sizes of a few windows earns little or no distance.

The plot still has to reach 25 m, carry a light whose top is at least 20 m, and stay within the 30 × 30 m lot and 100 m height cap. All previous exact-copy, file, text and geometry checks apply. [Format reference](PLOT.md)

## Six worked designs

| Commission | Finished design | What falls short |
| --- | --- | --- |
| Starter ferry stair | The shelter, boarding stair and signal house resolve into 29 substantial parts, 22 forms, 8 elevations and 15 sites. [The last ferry](../test/fixtures/quality/p021.json) | The first signal mast lights the berth with just 4 substantial parts. The landing needs 24 more. [Unfinished landing](../test/fixtures/quality/p021-unfinished.json) |
| Standard climbing kiln | Three stoking mouths follow the grade below one flue. The pottery rack makes the working yard readable. Its counts are 38 parts, 21 forms, 11 elevations and 11 sites. [Three fires uphill](../test/fixtures/quality/p022.json) | The shorter works clear the starter tier. They stop at 29 parts, one short of this commission. [Unfinished kiln](../test/fixtures/quality/p022-unfinished.json) |
| Showcase bell foundry | Look from the casting moulds through the hoist to a second suspended bell. The foundry has 56 parts, 33 forms, 19 elevations and 22 sites. [The long pour](../test/fixtures/quality/p023.json) | The partial foundry clears standard. Its 33 substantial parts leave it 11 short of showcase. [Unfinished foundry](../test/fixtures/quality/p023-unfinished.json) |

## Run the desk check

Write the file only at the path assigned by the desk. For a ferry stair commissioned on p021, run the following from the project root.

```sh
node tools/desk-check/local.mjs plots/p021.json
```

The final line begins with `ACCEPTED` on success. A rejection gives the measured shortfall or names the tower your design resembles. To try a worked study without filling its slot, run `node tools/desk-check/plot.mjs test/fixtures/quality/p023.json`. A future contribution can change the nearest neighbour. The fixture tests reproduce the examples against a fixed comparison set.

## Inspect the tier measurements

From the project root, run the survey on a plot named for its slot.

```sh
node tools/plot-survey.mjs plots/p021.json
```

It shows substantial parts, forms, base levels and plan sites with their
minimums. It also names the closest plot in your checkout and gives the
measured distance and required minimum for that pair. A fresh checkout keeps
the comparison current. You can survey a well-formed plot below its tier
minimums while you are revising it. Run the local desk check for the verdict
against all existing plots.

## Work bounds and older plots

Each file is at most 32,768 bytes and contains at most 64 primitives. Richness and craft survey at most 64 × 64 enclosure tests and 64 × 64 distances between horizontal centres. Each median sorts at most 64 entries. For each of at most 119 other plots, each of two scale comparisons builds at most 4,096 possible pairs and takes at most 64 matching passes over those edges. The separate exact comparison visits at most 64 keys. All of this work uses local files.

CI reads both the commission and the accepted geometry from the trusted base checkout. The original plots are recorded by ID and SHA-256 in [the historical register](../desk/legacy.json). Only publication of the same archived bytes retains the earlier admission. A new file for a reopened plot takes the full current check. The three founding examples also have [seed requirements](../desk/seed-specs.json). Their files remain available for direct calibration alongside the current studies.

## Your name on a City of Towers plot

City of Towers shows your public handle beside the accepted plot in the walkable 3D city. The credit stays with that plot and appears on your contributor page.
