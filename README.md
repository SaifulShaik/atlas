# Atlas

A startup workspace shaped like a brain. Your notes are plain Markdown files on your own computer. Atlas turns them into a map you can think with, keeps them tidy, and lets your Claude skills draft work that waits for your yes.

> Atlas is being built right now. Things change from commit to commit.

## Try it

You need [Node 22.18 or newer](https://nodejs.org).

```sh
git clone https://github.com/SaifulShaik/atlas.git
cd atlas
npm install
npm start
```

Your notes live in `~/Atlas`. To use another folder, such as an Obsidian vault, run `npm start -- ~/path/to/folder`.

## Read more

- [How Atlas is built](docs/architecture.md)
- [How it should look and sound](DESIGN.md)

## License

[MIT](LICENSE)
