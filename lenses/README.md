# Build a lens for Cogvivo

Cogvivo's camera has face lenses and lens games: a real-looking beard, glitter cheeks, rock-paper-scissors with your hand, and more. They are made in **[Lens Studio](https://ar.snap.com/lens-studio)**, Snap's free lens editor, and run in the Cogvivo camera through Snap Camera Kit.

You can make one too. A good lens goes into the Cogvivo camera for players in 198 countries, with your name on Cogvivo's thank-you page.

## Start in 5 minutes

1. Install **Lens Studio 5** (free, Windows or Mac): [ar.snap.com/lens-studio](https://ar.snap.com/lens-studio).
2. Download this repository ([Code → Download ZIP](https://github.com/Timmy5314/cogvivo-community/archive/refs/heads/main.zip)) or clone it.
3. In Lens Studio, choose **Open Project** and pick `lenses/starter/Project.esproj`.
4. The starter is an empty lens that is ready for your face:
   - `Camera Object` shows the camera.
   - `Head Binding` follows the head (position, turning, tilting).
   - `Your lens goes here` is an empty spot on the head. Put your objects inside it, and they move with the face.
5. Add something from the **Asset Library**, or add a face effect from **Scene Hierarchy → + → Face** (Face Mask, Face Retouch, Eye Color and more).
6. Look at the **Preview** panel and switch between the sample videos to check your lens on different faces and in different light.
7. Use **File → Save As** with a new name, for example `lenses/community/pirate-beard/`.

## What makes a lens good enough for Cogvivo

Cogvivo only uses lenses that look **real and polished**. The bar is the beard and the mustache: they look like they really grow on your face.

- ✅ **Yes:**
  - realistic facial hair and make-up
  - face paint, such as your country's flag on your cheeks
  - glitter and freckles that sit on the skin
  - fun effects that follow the face exactly
  - games you play with your face or hands
- ❌ **Not accepted:**
  - flat stickers
  - 3D props that look fake
  - plain color filters (the camera already has those)
  - anything scary, rude, or that changes someone's skin color, body shape or ethnicity
- **It must work in the browser.** Cogvivo runs lenses on the web, through Camera Kit for Web, so:
  - Don't use **Easy Lens**: those lenses only work in the Snapchat app.
  - Don't use features that need a Snapchat account, such as Bitmoji, Friends or Snap Map.
  - Some plugins (for example Glam & Glitter) don't work on the web. If you're not sure, ask in your issue.
- **It must stay light.** Keep the lens under 8 MB and avoid huge textures. It has to run smoothly on a cheap phone.

### Lens games

A lens can also be a duel game, as long as there is a score: who catches the most, who wins rock-paper-scissors. Keep the score in one place in your script (for example `var score = 0;`) and describe the rules in your pull request. When we publish the lens, we connect the score to Cogvivo's duels, so you don't need any Cogvivo code or keys.

## Send your lens

1. Fork this repository and put your Lens Studio project in `lenses/community/<your-lens-name>/`. Only these go in:
   - `Assets/`
   - `Project.esproj`
   - `.gitignore`

   Lens Studio's `.gitignore` already leaves out `Cache/`, `Support/` and `Workspaces/`. Leave out the `.gitattributes` that Lens Studio makes: it would put your files in Git LFS, and this repository stores lenses as normal files.
2. Add a screenshot or a short screen recording from the Preview panel to the pull request.
3. Open a pull request titled `Lens: <name>`.

Not comfortable with git? Open a [lens idea issue](https://github.com/Timmy5314/cogvivo-community/issues/new?template=lens-idea.yml) with a link to a ZIP of your project instead.

**What happens next:**
1. We open your lens, test it in the Cogvivo camera on the web, and give feedback.
2. When it's ready, we publish it through Cogvivo's Snap account so it shows up in the Cogvivo camera.
3. You're credited on the thank-you page, if you want.

By sending a lens you agree to [CONTRIBUTING.md](../CONTRIBUTING.md). Only use assets that you made yourself, that come from Lens Studio's Asset Library, or that you are allowed to use.

## Ideas

Look at the issues labelled [`lenses`](https://github.com/Timmy5314/cogvivo-community/labels/lenses), or [share your own idea](https://github.com/Timmy5314/cogvivo-community/issues/new?template=lens-idea.yml).

---

Lens Studio and Camera Kit are made by Snap Inc. Cogvivo is not affiliated with Snap.
