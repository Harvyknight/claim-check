CLAIM CHECK
Finds games that are 100% off on Steam and Epic, and can claim them for you.
Needs a computer with Chrome, Edge or Brave. It doesn't work on phones.

INSTALL
1. Right-click the zip and choose "Extract All". Put the claim-check folder somewhere
   it can stay, such as Documents. If you delete or move it, the extension stops working.
2. Open chrome://extensions (in Edge: edge://extensions).
3. Turn on "Developer mode" and leave it on. Without it, Chrome switches the extension off.
4. Click "Load unpacked" and choose the claim-check folder (the one with manifest.json in it).
5. A setup page opens. Follow its four steps.

BEFORE YOU TURN ON AUTO-CLAIM
Both stores start with auto-claim off, so you only get alerts. Decide for your own account:
- Epic: its claim button certifies that you are over 18 and agree to the game's license.
  Turn this on only if that is true for every game it claims.
- Steam: its Subscriber Agreement bans scripts, and Valve can close accounts for it
  without a refund. The safe choice is to leave this off and press Steam's button yourself.

GOOD TO KNOW
- It works only while the browser is running. It checks when the browser opens and
  every few hours after that.
- It uses the store sign-ins in your browser. It never sees your passwords, and it
  contacts only Steam, Epic and GitHub (to look for updates).
- On Epic it presses the final button only when the checkout price reads zero.
- It stops and alerts you for human checks and license terms.
- Steam DLC is claimed only if its game is in your Steam library.
- This is not made or approved by Valve or Epic.

UPDATE
Step 4 of the setup page turns on automatic updates from github.com/Harvyknight/claim-check.
They can change the extension's code, so use them only if you trust the owner of that page.
In Brave, first open brave://flags/#file-system-access-api, choose Enabled and relaunch.
To update by hand instead: replace the files in the claim-check folder with the new ones. Claim Check loads them at
its next check, or press "Check now". Your settings are kept.

REMOVE
Click "Remove" on Claim Check at chrome://extensions, then delete the folder.

FOR TINKERERS
core.js reads the stores' lists, pages.js is what runs inside a store tab, background.js
does the schedule and claiming, settings.js is the settings form, updater.js handles updates.
Font: Geist, under the SIL Open Font License (fonts/LICENSE.txt).
