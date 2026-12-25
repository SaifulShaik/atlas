# Contributing

Thank you for helping. Small, focused changes are the easiest to review and the quickest to land.

## Set up

You need Node 22.18 or newer and Google Chrome for the browser tests.

```sh
git clone https://github.com/SaifulShaik/atlas.git
cd atlas
npm install
npm run dev -- --demo
```

This opens a sample company and reloads the page while you work. Nothing you change in the demo is kept.

## Before you write code

- Read [how Atlas is built](docs/architecture.md) and [how it should look](DESIGN.md).
- For anything bigger than a fix, open an issue first and describe the problem you want to solve.

## Before you send a change

```sh
npm run check       # types, unit and server tests, build
npm run test:e2e    # browser tests on that build
```

- Add a test that fails without your change.
- If the change is visible, look at it in both themes and on a narrow window. `node scripts/look.ts /today --theme light --size 390x800` takes a picture.
- Write the commit message as an instruction in plain words: "Keep the cursor in place after a merge".
- Never put real notes, names or keys into tests or examples.

## Adding a library

Atlas is small on purpose. Explain in the pull request why the library is worth its size, and prefer a few lines of our own code when they do the job.
