# Contributing to Cogvivo

Thanks for helping! Cogvivo was conceived and is made by **Tim Wijnands** ([Timmy5314](https://github.com/Timmy5314)). By submitting a pull request, issue or comment, you agree to these terms.

1. **Your contribution.** You only submit work you made yourself or are allowed to contribute.
2. **Licence.** You grant Tim Wijnands a **perpetual, worldwide, irrevocable, royalty-free and transferable licence** to use, modify, publish and sell your contribution, also commercially, and to pass this licence on to others (sublicence). You waive your moral rights as far as the law allows.
3. **No payment.** Contributing is voluntary and unpaid, unless something else was agreed in writing beforehand.
4. **Credit.** If you want, your name or username appears on Cogvivo's thank-you page.

## Code: the camera games

The code you can work on is in [`packages/camera-games/`](packages/camera-games/): 13 games you play with your face, written in TypeScript and running in the browser. [Try them in the playground first](https://timmy5314.github.io/cogvivo-community/play/).

1. **Set up.** Fork this repository, then run `cd packages/camera-games`, `npm install` and `npm run dev`. No camera? Play with the mouse. The [README](packages/camera-games/README.md) explains how the games work.
2. **Pick something.** Take an issue labelled [`good first issue`](https://github.com/Timmy5314/cogvivo-community/labels/good%20first%20issue) or [`camera-games`](https://github.com/Timmy5314/cogvivo-community/labels/camera-games), or open one to say what you want to do. For a big change or a new game, ask first in the issue so nobody does the same work twice.
3. **Keep duels fair.**
   - For anything that matters to the game, use `this.rand()`, not `Math.random()`.
   - Don't change the order of random numbers in an existing game unless you mean to change the game.
   - Use `this.unit` for sizes.
   - Keep the keys of messages between phones as they are.
4. **Check.** `npm test` and `npm run check` must pass. The same checks run automatically on your pull request.
5. **Open a pull request.** Describe what changed and why. A screenshot or a short clip from the playground helps a lot.

After review and merge, your change is brought into the Cogvivo app automatically and goes live with the next update. The rest of the app's code is private. If you keep helping, you can be invited to work on more of it.

## Lenses

Make a face lens or lens game for the Cogvivo camera in [Lens Studio](https://ar.snap.com/lens-studio), which is free. Open the empty lens in [`lenses/starter/`](lenses/starter/), build on it, and send it as a pull request in `lenses/community/<your-lens>/`. [How it works, and what makes a lens good enough](lenses/README.md).

## Translating

1. Improve an existing file in [`translations/app/`](translations/app/) or [`translations/challenges/`](translations/challenges/), or copy `en.json` to `<code>.json` for a new language, for example `ko.json`.
2. Translate only the text on the right side of the colon. Keep the keys on the left and anything in `{curly braces}` exactly as it is.
3. Open a pull request titled "Translation: <language>". An automatic check makes sure everything fits.
4. After review, your translation goes into the app. Then it also appears here.

## Ideas and bugs

- **Ideas** for challenges, places or features: [Discussions](https://github.com/Timmy5314/cogvivo-community/discussions).
- **Bugs**: [open an issue](https://github.com/Timmy5314/cogvivo-community/issues/new/choose).
- **Security problems**: privately, see [SECURITY.md](SECURITY.md).

<details>
<summary>Nederlandse tekst (Dutch)</summary>

Door een pull request, issue of reactie in te sturen ga je akkoord met deze voorwaarden.

1. **Jouw bijdrage.** Je stuurt alleen werk in dat je zelf hebt gemaakt of dat je mag inbrengen.
2. **Gebruiksrecht.** Je geeft Tim Wijnands een eeuwigdurend, wereldwijd, onherroepelijk, kosteloos en overdraagbaar recht om je bijdrage te gebruiken, aan te passen, te publiceren en te verkopen. Dat mag ook commercieel, en hij mag dit recht aan anderen doorgeven (sublicentie). Je ziet af van je persoonlijkheidsrechten voor zover de wet dat toelaat.
3. **Geen vergoeding.** Bijdragen is vrijwillig en onbetaald, tenzij vooraf schriftelijk iets anders is afgesproken.
4. **Vermelding.** Als je wilt, kom je met je naam of gebruikersnaam op de bedankpagina van Cogvivo.

</details>
