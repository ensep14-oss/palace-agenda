# User manual — The Palace Agenda

Cake order app for **El Palacio de la Hojuela**. Works without internet.

## 1. Home screen

- **Open agenda**: goes to the orders.
- **?** (top left): quick help.
- **⚙** (top right): settings.
- **Install app**: shows when the app is not installed on this device yet.

## 2. Settings

- **Language**: Spanish or English.
- **Dark theme**: on or off.
- **Admin settings**: password `mirllery`.

### Admin settings

| Option | What it does |
|---|---|
| Device: Tablet / Computer | Fits the layout. Tablet: big buttons for fingers. Computer: more orders per screen and keyboard shortcuts |
| Input: Touch / Mouse and keyboard | Set automatically with the device, can be changed |
| Name of this device | How the other device sees it when syncing (e.g. *Counter tablet*) |
| Orders before the + | In the agenda, how many orders are counted before showing "+" (with 3, a day with 5 orders shows **3+**) |
| Currency COP / USD and rate | Prices are stored in pesos. In USD they are divided by the rate |
| Flavors | Add, rename, move up/down or remove flavors |
| Home background | Plain, warm or your own image |
| Icon and font size | Four sizes |
| Narrator | Reads buttons and messages aloud |
| Vibration and sound | Feedback on tap |
| Signal colors | Color of each status, the calendar counter and buttons; three ready palettes and *Default palette* |
| Order reminder | On or off |
| Reminder interval (minutes) | How often the reminder appears (1 to 720). *Test reminder* shows it right away |
| System notifications | *Allow* so the reminder also alerts with the app in the background |
| Show Print button | Shows or hides printing |
| Printer type | *Normal page*, *POS 58 mm* or *POS 80 mm* (thermal roll printer) |
| Photos on the ticket / Footer message | POS only: print the order photos and the closing message (empty = no message) |

## 3. Writing down an order

1. In the agenda tap **New**.
2. Fill in customer, phone, cake type, size, flavor (or *Other flavor…*), decoration, date, time, place, price and deposit. **Name, date and cake type** are required.
3. **Attach photo**: up to 6 photos.
4. **Save order**.

When saved, the order goes into the database and also into **its own file** (copy 1). The card shows ✓ *Copy on this device*.

Tap any order to edit it, change its status (Pending, Finished, Delivered), **send it to the customer on WhatsApp**, print it or delete it.

## 4. List and Agenda

**List**: search bar, status buttons, *From today / All dates*, filters by time of day, flavor and size, and sorting by date and time, time of day, highest or lowest price.

**Agenda**: month calendar with the number of orders per day, ‹ › arrows to change month, **Go to today**, and tap a day to see its orders.

## 5. Sending orders to the other device (copy 2)

Everything happens inside the app, with no internet and no files to look for. The red number on **Send / receive** shows how many orders have no copy on the other device yet.

**First**: both devices must be on the **same Wi‑Fi** (the shop's, even without internet), or one shares its **hotspot** (or **Bluetooth tethering**) and the other joins it.

**Connect**
1. On the first device: **Send / receive → Show code**. A QR code appears.
2. On the other device: **Send / receive → Scan code** and point the camera at the first device's code. It now shows its own code.
3. On the first device tap **It scanned it: read its reply** and point the camera at the other device's code.

The devices connect and pass orders **both ways**, with photos, and confirm copy 2. At the end both show **Done: both devices are up to date** with what was sent and received. Keep the app open on both until it finishes.

If they don't connect: check they are on the same network and try again. If a device has no camera or there is no Wi‑Fi, use **More options → Send as a file** (Bluetooth, Quick Share or USB) and **Receive a file** on the other; on the tablet you can also open the file that arrived and **Share → The Palace Agenda**.

If an order was changed on both devices, the most recent change wins. Deleted orders are also deleted on the other device.

## 6. General backup

Tap **Backup**: choose the drive (*App internal storage*, *Downloads folder*, or a drive you add — USB 1, USB 2… on computers), **Back up now**, the **automatic backup every 2 hours** (while the app is open; if the USB is missing the copy goes to internal storage and the app tells you), **Export to Excel (CSV)**, **Export everything as JSON**, **Share backup** and **Restore from a backup** (replaces all data on the device).

On tablets the browser can't pick a USB folder directly: save to Downloads and move the file with the *Files* app.

If the database ever gets damaged, the app rebuilds it from each order's own copy and tells you when it opens.

## 7. Printing

Tap **Print**, pick the day and tap **Print**: the system window opens with the connected printers (Wi‑Fi, USB or Bluetooth). Each order also has **Print order**.

**POS printer (thermal roll)**: in admin settings choose *POS 58 mm* or *POS 80 mm*. *Print order* prints a ticket with order number, delivery, customer, cake, price, deposit, **balance** and the footer message; *Orders of the day* prints the day's list with the total balance. The ticket is as wide as the roll and exactly as long as its content. In the print window pick the POS printer and, if offered, margins *None* and the roll paper size. **Android tablet**: install your printer brand's print service app (or one like RawBT) and pair the printer by Bluetooth or USB so it shows in the print window. **Computer**: install the printer driver.

## 7b. Order reminder

Every few minutes (the admin sets the *Reminder interval*) a card with a sound appears at the top right with **today's** orders still to deliver, marking **late** ones, and how many there are tomorrow. Tap an order to open it or **Got it** to close. If nothing is pending it doesn't appear. It works while the app is open; with *System notifications* allowed it also alerts when the app is open in the background.

## 8. Keyboard shortcuts (Mouse and keyboard mode)

Enter (home) open agenda · N new order · L / A list / agenda · T today · / search · ← → month · Esc close.

## 9. Tips

- Make a **general backup at the end of each day** and keep it on a USB drive.
- Sync both devices several times a day.
- Install the app (don't only use it from the browser) so the system protects the data.
