# Hokora Brand Assets

Aset logo resmi untuk **[kangmochi/Hokora](https://github.com/kangmochi/Hokora)** — *Secondary market for transferable claims on locked CCA bids*.

## Daftar File

| File | Dimensi | Penggunaan |
|---|---|---|
| `banner-github.svg` | `1280×640` | Banner hero `README.md` & GitHub Social Preview (vektor) |
| `banner-github.jpg` | `16:9` | Banner hero resolusi tinggi (raster) |
| `logo-wordmark-dark.svg` | `1200×360` | Lockup `HOKORA` transparan untuk background gelap |
| `logo-wordmark-light.svg` | `1200×360` | Lockup `HOKORA` transparan untuk background terang |
| `logo-icon.svg` | `512×512` | Ikon kuil *hokora* transparan (dark mode) |
| `logo-icon-dark.svg` | `512×512` | Ikon kuil dengan badge obsidian (avatar, app icon) |
| `logo-icon-light.svg` | `512×512` | Ikon kuil transparan (light mode) |
| `favicon.svg` | `64×64` | Favicon browser (`web/public/favicon.svg`) |

## Palet Warna

- **Obsidian Dark:** `#0B0D12`
- **Vermilion Primary:** `#F03852`
- **Vermilion Deep:** `#DC2642`
- **Vermilion Glow:** `#FF7588`
- **Alabaster White:** `#F2F4F8`
- **Light Mode Ink:** `#11141D`

## Cara Pasang di `README.md` (Auto Dark/Light Mode)

Salin aset ke folder `docs/assets/` di repo Hokora, lalu tempel di bagian paling atas `README.md`:

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-wordmark-light.svg" />
    <img alt="Hokora" src="docs/assets/logo-wordmark-dark.svg" width="420" />
  </picture>
</p>
```

Atau pakai banner gelap penuh:

```markdown
![Hokora](docs/assets/banner-github.svg)
```

## Cara Pasang di `web/` (Favicon)

Salin `favicon.svg` ke `web/public/favicon.svg`, lalu tambahkan di `<head>`:

```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
```
