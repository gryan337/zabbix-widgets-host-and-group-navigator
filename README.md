# RME Host and Hostgroup Navigator

A navigator widget for Zabbix dashboards that lets users click **host groups** as well as hosts.

It starts from the stock Host navigator and adds group selection, nested-group folders, a search box, a header pin, and several options for large installs with many host groups.

## Widget on a dashboard

<img src="screenshots/Dashboard.png" width="750" height="450" />

## Configuration form

<img src="screenshots/Configuration.png" width="525" height="450" />

## Host groups behind the dashboard screenshot

<img src="screenshots/DataCollection_HostGroups.png" width="900" height="400" />

> **Screenshot:** _(add additional screenshots here as the widget evolves)_

---

## What this widget adds

- **Click a host group.** Any folder in the tree can be clicked. The group ID is sent to linked widgets so they redraw for the whole group, not just one host.
- **Nested group folders.** When Group by = Host group, a group named `Region/City/Site` is drawn as three nested folders:

```
Region
  └── City
        └── Site
```

  Zabbix already treats a parent group as "this group plus every child", so clicking `Region` sends the parent group and downstream widgets include everything under it.
- **Search box.** When Group by = Host group, a search box with a dropdown appears above the tree. Type part of a group name (`*` works as a wildcard), press **Enter** to pick the first match, or click the chevron to browse the full list.
- **Show host groups only.** Hide the host leaves and show just the group folders. Pair this with a second navigator that listens on Host groups to make a two-step picker (groups on the left, hosts on the right).
- **Exclude host groups.** Hide groups (and their children) you never want in this picker.
- **Reset entry.** Optionally add a `RESET DISPLAY` row at the top. Clicking it clears the host selection in linked widgets.
- **Do not auto-select first entry.** Stock behavior picks the first row for you when another widget is listening. Turn that off here.
- **Remembered selection.** The last host and host group you clicked are kept in your Zabbix user profile (shared across dashboards and browsers). When you switch dashboard pages or reload, this navigator (and any other RME navigator with the same groups) re-selects what you had.
- **Pin to dashboard header.** Show the navigator as a button in the dashboard header instead of on the grid.
- **Safe default.** When Host groups, Host patterns, and Host tags are all blank (and Show host groups only is off), the tree stays empty instead of listing every host on the server.
- **Separate limits.** Independent **Host limit** and **Host group limit** (each up to 50,000).
- **Keyboard friendly.** Arrow keys move, Right/Left open and close folders, Enter picks, Esc closes the search dropdown and the header popover.

---

## Why nested group folders

Zabbix host groups like `Region/City/Site` are flat strings, but almost everywhere in the UI picking a parent group includes its children. If you also create the parent groups (`Region` and `Region/City`) in **Data collection → Host groups**, each level has its own group ID. This widget then draws them as real folders, and clicking any level sends that level's group ID.

---

## How to install

1. Copy the `zabbix-widgets-host-and-group-navigator` folder into `ui/modules/` in your Zabbix frontend (RPM default: `/usr/share/zabbix/ui/modules/`).
2. Go to **Administration → General → Modules** and click **Scan directory**.
3. Find **RME Host And Hostgroup Navigator** and click **Enable**.

---

## How to add it to a dashboard

1. Open a dashboard and click **Edit dashboard**.
2. Click **Add widget** and pick **RME Host And Hostgroup Navigator** in **Type**.
3. Set at least one of **Host groups**, **Host patterns**, or **Host tags** (or turn on **Show host groups only**).
4. Add a **Group by** row of **Host group** if you want the folder tree.
5. Click **Add**, then **Save changes**.
6. In the widget you want to drive, set its **Host groups** or **Host** source to **Widget** and pick this navigator.

> **Screenshot:** _(add screenshot of the Add widget dialog)_

---

## Settings

| Field | What it does |
|---|---|
| **Host groups** | Only look at hosts in these groups (children included). Can also point at another widget (chevron → **Widget**). |
| **Exclude host groups** | Hide these groups (and their children) from the tree. |
| **Host patterns** | Only look at hosts whose name matches. `*` is a wildcard. |
| **Host status** | **Any**, only **Enabled**, or only **Disabled** hosts. |
| **Host tags** | Only look at hosts with these tags. **And/Or** vs **Or** controls how multiple rows combine. |
| **Severity** | Only keep hosts that currently have a problem of at least one of the checked severities. Leave blank for all hosts. |
| **Show hosts in maintenance** | Include hosts that are in a maintenance window and show the maintenance badge. |
| **Do not auto-select first entry** | When on, nothing is picked for you on first load. When off (default), the first group or host is picked so linked widgets have data right away. |
| **Update on filter only** | When on, the tree stays empty until **Host groups** receives a value from another widget. Use this for the "hosts" half of a two-navigator setup. |
| **Add a Reset** | Adds a `RESET DISPLAY` row at the top of the tree. Clicking it tells linked widgets to go back to their default state. |
| **Show host groups only** | Hide the host leaves and show only the group folders. Requires a **Group by** row of **Host group**. |
| **Host group limit** | Only shown when **Show host groups only** is on. Stop after this many groups that actually contain hosts (1-50,000). |
| **Show problems** | Show problem counts next to each row. **All** = include suppressed, **Unsuppressed** = hide suppressed, **None** = no counts. |
| **Order hosts by** | **Name (ascending)** (default), **Name (descending)** or **Problem severity** — worst problems first (severity, then how many at that severity, then name; hosts without matching problems keep name order at the end). Ordering applies to the host rows; group folders keep their own name order. The sort happens BEFORE the host limit, so with **Problem severity** the worst hosts - and with **Name (descending)** - are never cut by the limit. **Problem severity** is disabled when **Show problems** is **None** (the name orders stay available). Without a **Host groups** filter the problem scan covers every problem the viewer can see — scope the widget to groups on large installs. |
| **Only hosts with problems** | Hide hosts without matching problems. Matching honors the **Severity** filter and the **Show problems** mode (suppressed problems do not count under **Unsuppressed** — unlike the **Severity** filter alone, which is suppression-blind). The host limit applies to the filtered set. Disabled when **Show problems** is **None**. |
| **Pin to dashboard header** | Show this navigator as a button in the dashboard header (next to the time picker) instead of on the grid. The grid cell shrinks to a small placeholder you can still click to edit. Linked widgets reference it exactly as before. |
| **Group by** | Up to 10 rows. Choices are **Host group**, **Host tag value** (type the tag name), and **Severity**. **Host group** cannot be mixed with the other two. The order of rows is the folder order. |
| **Host limit** | Stop after this many hosts (1-50,000, default 100). If more match, a "N of N+ hosts are shown" note appears. |
| **Override host** | On template dashboards: use the dashboard host. |

---

## Using the tree

> **Screenshot:** _(add screenshot of the tree with a group selected and the search dropdown open)_

- **Click a host** → that host is sent on the Host channel.
- **Click a group folder** → that group is sent on the Host group channel. Click the same folder again to clear it.
- **Click the arrow** → open or close a folder without selecting.
- The widget scrolls to keep the selected row in view after a refresh.
- If you click while another widget is still loading, a small warning tooltip appears and the click is ignored. Try again once the spinners stop.

### Search box

Only shown when **Group by** includes **Host group**.

- Type part of a group name. The dropdown filters as you type. `*` matches anything.
- **Enter** picks the first match. **↑ / ↓** move through the list, then **Enter** picks. **Esc** clears the box.
- Click the chevron to open the full list without typing.

### Keyboard shortcuts in the tree

| Key | What it does |
|---|---|
| `↑` / `↓` | Move to the previous / next row. |
| `→` | Open the folder. |
| `←` | Close the folder, or jump to its parent. |
| `Enter` / `Space` | Select the focused row. |

### Pin to dashboard header

> **Screenshot:** _(add screenshot of the pinned header button and its open popover)_

- The navigator becomes a button in the dashboard header bar.
- The button label and tooltip show the current selection path.
- **Click**, **Enter**, or **`↓`** on the button opens the popover with the search box and tree inside.
- **Esc** or clicking outside closes the popover.

---

## Linking to other widgets

### What this widget can receive

| Kind | How to use it |
|---|---|
| **Host group** | **Host groups** → chevron → **Widget**. |

### What this widget can send

| Kind | What is sent |
|---|---|
| **Host / Hosts** | The clicked host (also sent as a one-host list). |
| **Host group / Host groups** | The clicked group folder's group ID (also sent as a one-group list). |

Clicking a selected group a second time, or clicking **RESET DISPLAY**, sends a special "cleared" marker so linked widgets know to go back to their unfiltered state.

---

## Tips

- **Two-step picker.** Put two of these widgets side by side. On the left: turn on **Show host groups only**. On the right: set **Host groups** → **Widget** → the left navigator, and turn on **Update on filter only**. Now pick a group on the left, then a host on the right.
- **Create the parent groups.** For `Region/City/Site` folders to be clickable, make sure `Region` and `Region/City` also exist as host groups in **Data collection → Host groups**.
- **Nothing shows up.** The tree stays empty until Host groups, Host patterns, or Host tags is set — or until **Show host groups only** is on. If **Update on filter only** is on, it also waits for the upstream widget.

---

## Compatibility

Built for Zabbix 7.4. Does not change the stock **Host navigator** widget — this module adds a separate widget type alongside it.
