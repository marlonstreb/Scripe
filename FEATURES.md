# Scripe features

<!-- VERSION IS WRITTEN IN SEVERAL PLACES. If you change the line below, also change:
shared/version.js, "version" in package.json, and both "scripe" "version" lines in package-lock.json
(package files drop leading zeros: 1.19.01 is written 1.19.1).
Update the version for every feature addition (add 1 to the SECOND number, reset the third to 00) and every big fix (add 1 to the THIRD number). -->
Version 1.47.01

- 1.47.01: the interface is sized for the monitor it is on: text no longer shrinks on 1080p screens, everything grows on bigger ones, and the projects page's top bar and version number are readable everywhere.
- 1.47.00: the installed Windows app updates itself: new versions download in the background, then a notice (or the File menu) offers "Update and restart".
- 1.46.05: fixes for lost title page and beat sheet text, restoring versions (characters, shot marks, comments), undo on every tab, suggestions (nothing already in the script can change while suggesting), Final Draft and Fountain files, long shot captions, returning LAN guests, GIF pictures and forgotten desktop passwords. The server checks what reviewers change, and project files are written in pauses.
- 1.46.04: a code is only made once the server address answers, and joining and starting show a progress notice.
- 1.46.03: joining by code works while a new Cloudflare address is still missing from DNS, and a code used before follows the host to its new address. Closing the app stops the server and cancels its codes.
- 1.46.02: hosting uses the 1.40 Cloudflare tunnel again. The localhost.run backup is removed.
- 1.46.01: faster loading of a host's project, a loading message, and join.log for pages that do not load.
- 1.46.00: backup tunnel (localhost.run) when the Cloudflare address cannot be looked up.
- 1.45.06: hosting and joining connect the same way they did with invite links again. Invite codes stay.
- 1.45.05: fix for guests getting "Could not reach the host" when the host's tunnel name could not be looked up.
- 1.45.04: fix for hosting failing to start with "did not give a working address".
- 1.45.03: hosting starts sooner.
- 1.45.02: gets a new address when Cloudflare does not publish one, and keeps a tunnel.log.
- 1.45.01: hosting starts faster.
- 1.45: invite links are replaced by 8 character invite codes.
- 1.44: opening an invite link in a browser can open Scripe and join; fix for new invite links saying the host could not be reached.
- 1.43.03: fixes for Enter and Tab around character names, parentheticals and dialogue.
- 1.43.02: reply to replies, a Restore button for resolved comments, no accent border on title boxes, fix for page breaks sometimes losing their gap and margins.
- 1.43.01: home page re-sorts on every visit, smaller chat times, wider chat window, red dot for new chat messages.
- 1.43: character name prefixes, deleting revisions, chat for view-only members, fix for typing stopping after a system dialog.
- 1.42: project chat, character sheet reordering and smaller sheets, resolved comments list, beat sheet page sync, fixed tab headers.
- 1.41: replies to comments.
- 1.40: projects joined by invite link stay on your Projects page until the host closes Scripe, and can be opened again.
- 1.39: Host to LAN is open to anyone on the network, with a pop-up to join; a new invite link replaces the last one.
- 1.38: invite links moved from Host to Share, can be used by 1 to 4 people, and everyone joining by link starts as Reviewer.
- 1.37: desktop opens maximized, a title entered on the title page names an untitled project, one Import menu and a "+ Tag" button on sticky notes, sticky textures stay put, steadier project cards on resize.
- 1.32: drag scenes to reorder, selected-scene outline, cork texture option (sticky notes, storyboard), one-row drawing tools, palette card color icon, title box focused on the home page.
- Host button (desktop): Host to LAN, and Host to server Invite links are made in Share.
<!--
VERSIONING (instruction for anyone, including an AI, changing this project):
Versions use the format #.##.## (major release . smaller feature release . bug fix).
  Update the version for every feature addition (add 1 to the SECOND number, reset the third to 00) and every big fix (add 1 to the THIRD number).
  Major release: add 1 to the first part, reset the others to 00.
Set it in shared/version.js (what the app shows), copy it to the line above, and set "version" in
package.json and package-lock.json to the same number without leading zeros.
-->

## Writing and planning

**Script**
- Standard screenplay layout with real pages and a title page
- **Tab** changes the line type, **Enter** starts the next line, **Ctrl/Cmd + 1–9, 0** picks a type
- **Alt + Up/Down** moves a page at a time, **Shift + Alt + Up/Down** a scene at a time
- Suggestions for the line you're typing
- Import Fountain, Final Draft (`.fdx`), text and PDF scripts
- Print or save as PDF, and export to Fountain
- Auto-format for pasted or messy scripts
- Fullscreen writing and spellcheck on/off
- Script graphs: dialogue, characters, scenes, locations, Bechdel test and daily progress
- Time spent writing and thinking

**Planning**
- Beat sheet: Save the Cat, 3 act, 4 act or 5 act
- Sticky notes with labels, tags, photos, rows and columns
- Storyboard with scenes, shots and images
- Character profiles
- Up to 32 scratchpads for loose writing; double-click a name to rename it
- Instanced shots carry a link mark, plus colour dots once two or more shots are instanced
- One paper colour shared by every tab with paper (default #c4c2bd)
- Scroll bars follow the background colour and hide in fullscreen until the pointer is near the edge

**Working together**
- Live editing with named cursors
- Comments with replies, and suggested edits that can be accepted or rejected
- Click green suggested text to approve or reject that section from a small box under the mouse
- Invite people by email as Co-Owner, Editor or Reviewer
- Saved versions, automatic snapshots and restore

**Projects**
- Card colours and photos, stars, sorting and a trash
- Accent, paper and background colours
- Works on phones
- Email and password sign-in, or Google

## Sharing and multi-user
- Name flags on other people's cursors in the script.
- LAN guests are warned when the host disconnects.
- Web: invite by email with a private one-time link, and change each person's permission from a dropdown in Share.
- The owner can transfer ownership to a co-owner.
- Host to LAN (desktop app): anyone on your network with a named account can join, starting as reviewer.
- The desktop Projects page lists LAN projects being hosted nearby.
