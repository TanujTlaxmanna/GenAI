# Checkpoint 1 final test

The refresh covers the public site, account screens, project management and both integrated editors. The theme follows the system by default and saves an explicit choice in the browser. Switching themes keeps each editor mounted. This walkthrough uses a disposable project in the local preview.

## Final sign-off checks

1. **Open and navigate.** Open the home page. Check the artwork loads and Product, Features, Templates, Docs and Open workspace reach their intended pages. Use Tab to reach the main controls and confirm the focus outline stays visible.
2. **Switch themes.** Switch to Dark and then Light, reload, and navigate between the dashboard, project settings and both editors. The chosen theme should persist, including the CAD grid and circuit canvas. On a fresh browser profile, the interface should start in the system theme.
3. **Check the layout.** Try a phone-width viewport around 390 px, a tablet width around 768 px and desktop. The page should fit without horizontal page scrolling. In Circuits, the diagram can scroll inside its own canvas.
4. **Test access.** Sign up with a test account, sign out and sign back in. Paste a private project URL while signed out to check that it prompts for sign-in. A second test account should receive a project-unavailable response for the first account's private project.
5. **Create a clean combined project.** Create one through the dashboard. Check that its settings show both editors. Rename it and confirm the dashboard and project search show the saved name.
6. **Exercise CAD.** Add a box, move it, switch camera projection, and try undo and redo. Add a primitive and try a Boolean on two overlapping shapes. Use Run or Step and then Reset in a primitive-only scene. Flip the theme with an unsaved edit and confirm the edit stays in view. Click **Save project**.
7. **Exercise Circuits.** Add a resistor or LED. Switch between breadboard and schematic, connect two compatible terminals, and open **Checks**. Flip the theme with an unsaved edit and confirm the edit stays in view. Click **Save circuit** and note the revision number.
8. **Save and restore both sections.** Refresh both editors to confirm the saved shape and circuit are present. Make and save another change in either editor. In **Project settings → Version history**, restore the revision noted in step 7. Both sections should return to their earlier state, the restore should create a new revision, and the later version should remain in history.
9. **Check stale saves.** Open the saved project in two tabs at the same revision. Save an edit in one, then try saving an edit in the other. The second tab should report a newer revision and retain its local changes until you choose whether to reload.
10. **Check project management.** On your disposable project, export JSON and import it into a new combined project. Check both sections reopen. Archive then unarchive the project. If you try **Move to trash**, use **Projects → View → Trash → Restore** to recover it.

Record any failure with its step, browser, device width, theme, project type and revision. The final approval is for this Checkpoint 1 refresh. Checkpoint 2 feature work remains paused until the team approves the handoff.

## Artwork

The built-in image generation tool created `apps/web/public/prototype-studio.webp`. Its final prompt was:

> Use case: product-mockup. A wide landscape editorial hero asset for a modern CAD and electronics engineering workspace. Create a beautifully photographed tabletop prototype: the top half of a small deep-indigo 3D-printed enclosure with softly rounded edges is suspended slightly above its matching lower housing, with a compact teal PCB, copper traces and small machined brass standoffs between the halves. One chartreuse green physical accent. Photorealistic premium product design editorial, materials tactile, print layers subtle, diffused directional studio light, three-quarter isometric composition on a saturated periwinkle-blue seamless background, hard details and soft falloff, bold contemporary colors. Entire small assembly centered in frame, margin around the outer perimeter for flexible landscape cropping. This is a marketing image, not a diagram. No logos, no text, no numbers, no interface, no watermark, no people.
