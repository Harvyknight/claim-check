# Claim Check

A Chrome, Edge and Brave extension that finds games that are 100% off on Steam and Epic, and can claim them for you. It works on computers, not phones.

**[Download claim-check.zip](https://github.com/Harvyknight/claim-check/raw/main/claim-check.zip)**

## Install

1. Right-click the zip, choose **Extract All**, and keep the `claim-check` folder somewhere permanent.
2. Open `chrome://extensions` (in Edge, `edge://extensions`). Turn on **Developer mode** and leave it on.
3. Click **Load unpacked** and choose the `claim-check` folder, the one with `manifest.json` in it.
4. Follow the setup page that opens. Step 4 turns on automatic updates.

**Using Brave?** Before step 4, open `brave://flags/#file-system-access-api`, choose **Enabled** and relaunch. Brave has folder access off by default, and updates need it.

## Before you turn on auto-claim

It starts off for both stores, so you only get alerts. Decide for your own account:

- **Epic:** its claim button certifies that you are over 18 and agree to the game's license. Turn this on only if that is true for every game it claims.
- **Steam:** its Subscriber Agreement bans scripts, and Valve can close accounts for it without a refund. The safe choice is to leave this off.

## What it does and doesn't do

- It uses the store sign-ins already in your browser and never sees your passwords.
- It contacts only Steam, Epic and GitHub (to look for updates).
- On Epic, it presses the final button only when the checkout price reads zero.
- It claims Steam DLC only if the game is in your library.
- It stops and alerts you for human checks and license terms.

Not made or approved by Valve or Epic.

## Releasing a new version

Change the files in `claim-check`, run `python release.py 1.5.0` with the new version number, then commit and push everything together.
