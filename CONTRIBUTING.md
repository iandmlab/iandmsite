# Contributing

Thanks for helping. Issues are the main channel: bug reports, wrong numbers on a sheet, questions, ideas. English or Vietnamese both welcome (*Góp ý bằng tiếng Việt cũng được*).

For code changes:

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. `npm install`, then make your change. Node 22.18 or newer; TypeScript runs directly in Node, there is no build step.
3. Run `npm test`. It must end with `all passed`. If you changed `pipeline/`, also run `py -3.12 tests/canopy_seam.py`, `py -3.12 tests/wide_area.py`, `py -3.12 tests/fill_heights.py`, `py -3.12 tests/box_area.py` and `py -3.12 tests/overture_release.py` (macOS / Linux: `python3.12`). If you changed how a sheet looks, regenerate the reference sheets with `npm run golden`, look at every changed SVG, and say so in the pull request.
4. Write code comments and commit messages in English, short and in the imperative ("Fix footer wrap on long attributions").
5. Keep the core (`app/core/`) free of file system, network and clock access: the same input must give the same bytes in Node, the browser and the MCP server.
6. Data: never add a source without its licence and attribution in the pipeline config and in [DATA-LICENSE.md](DATA-LICENSE.md). No area east of 109.5° E.

By contributing you agree that your code is released under the MIT licence of this repository.
