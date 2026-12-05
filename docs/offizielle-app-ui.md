# Offizielle DWARF-App: UI-Inventar (Screenshots 04.12.2026)

Referenz aus den mitgeschickten App-Screenshots (DE). Kein 1:1-Nachbau der Mobile-UI geplant — nur Funktionsumfang als Zielkatalog.

Status-Spalte bezieht sich auf **unsere Desktop-App**.

| Status | Bedeutung |
|--------|-----------|
| ja | grob vorhanden |
| teil | teilweise / vereinfacht |
| nein | noch nicht |

## Live / Aufnahme (Hauptansicht)

| Feature | Status | Notiz |
|---------|--------|-------|
| Live Tele + Weit (PiP / dual) | teil | beide Streams; kein offizielles PiP-Layout |
| Joystick / D-Pad + Stopp | ja | |
| Statusleiste: Belichtung, Gain, Filter (VIS) | teil | Werte in Sidebar, kein Status-Strip wie App |
| Temp / Akku / Speicher / Uhr | teil | Temp+Akku in Status; kein freier Speicher |
| Fokus-Leiste: ∞, +/−, Position, AF | teil | +/−, AF; keine Fokusposition-Anzeige, kein ∞-Shortcut |
| Auslöser / Capture-Button | teil | Foto-Button; kein großer Modus-Auslöser |
| Auflösung 4K-Anzeige | nein | |
| Galerie-Shortcut | teil | Transfer-Tab statt In-App-Galerie |
| Atlas-Shortcut aus Live | teil | eigener Tab |

## Modus-Auswahl

| Modus | Status | Notiz |
|-------|--------|-------|
| Allgemein | nein | |
| Deep Sky | teil | Stacking/GoTo vorhanden, kein Modus-Schalter |
| Sonnensystem | teil | Sonne/Mond im Katalog |
| Milchstraße | nein | |
| Sternspuren | nein | |
| Auto-Capture | nein | |
| Pano | nein | |

## Kamera Tele (Sidebar)

| Feature | Status | Notiz |
|---------|--------|-------|
| Tab Tele / Weit / Einstellungen | teil | Tele/Weit-Tabs; App-„Einstellungen“-Untermenü fehlt |
| Auto-Parameter an/aus | ja | Hinweis ≤15 s / EQ |
| Schnell anwenden | nein | |
| Filter VIS / Astro / Duo-Band (HO) | ja | |
| Belichtungszeit (1/10000 … 120 s Tele / 90 s Weit) | ja | D3-Tabelle |
| Verstärkung (Gain 0…240) | ja | |
| Anzahl (1…999) | ja | setBurstCount (Gear-Snap) |
| Geschätzte Zeit | ja | Belichtung × Anzahl (Auto = 15 s) |

## Kamera Weit

| Feature | Status | Notiz |
|---------|--------|-------|
| Belichtung + Auto | teil | Exposure-Mode; Auto-Button wie App nachziehen |
| Verstärkung | ja | |
| Anzahl | nein | |
| Geschätzte Zeit | nein | |
| Kein Filter (nur Tele) | ja | Filter nur Tele |

## Einstellungen (Foto / Andere)

| Feature | Status | Notiz |
|---------|--------|-------|
| Einzelformat FITS / TIFF | nein | |
| Vorschau Einzelbild / Gestapelt | teil | Stack-Vorschaubild; kein Umschalter |
| Kalibrieren (Untermenü) | teil | Atlas-Tab; Toggle „Obligatorische Kalibrierung“ fehlt |
| Fokusinfo: Unendlich, Tele-Fokusposition, Aktualisieren | nein | |

## Kalibrierung

| Feature | Status | Notiz |
|---------|--------|-------|
| Start / Stopp | ja | |
| Obligatorische Kalibrierung bei jedem GoTo | nein | |

## Atlas / Himmelskarte

| Feature | Status | Notiz |
|---------|--------|-------|
| Sternenkarte RA/Dec-Gitter | teil | Aladin Lite (online) + Coo-Grid; Standort weiter OSM |
| Objekt suchen / Kataloglisten | teil | OpenNGC-helles Set + Sonne/Mond; kein DWARFLAB-/GAIA-Bulk |
| Tabs Empfohlen / Favoriten / Dwarflab | teil | Empfohlen + Favoriten + Katalog (kein proprietärer Dwarflab-Tab) |
| Nebel/DSOs eingekreist | teil | OpenNGC Maj/Min → Aladin-Kreise/Ellipsen |
| Typfilter (Nebel, Galaxie, Sternhaufen, Planet, …) | ja | |
| Sichtbarkeit / Höhe / Zeitfenster pro Objekt | teil | Höhe + grobes Zeitfenster aus Standort |
| GoTo / Capture-Shortcut am Objekt | teil | GoTo (+ Leiste); kein Capture-Workflow |
| Viewfinder-FOV (DWARF 3 Tele ≈ 2.95°×1.66°) | ja | Tele/Weit umschaltbar (Weit 40.48°×30.36°) |
| Astro-Mosaik (Skalierung, Zeit-Schätzung) | nein | bewusst später |
| Zielfilter (Datum/Nacht, Magnitude, Höhe, Azimut) | teil | Höhe, Magnitude, nur sichtbar; kein Azimut-Kompass |
| Gespeicherte Filter | teil | letzte Zielfilter in localStorage |

## Fokus (Live-Overlay der Offiziellen)

| Feature | Status | Notiz |
|---------|--------|-------|
| Manuell +/− | ja | |
| AF | ja | |
| Fokusposition lesen/anzeigen | nein | |
| Unendlich setzen | nein | |

## Bewusst nicht nachbauen (Mobile-Chrome)

- exaktes Landscape-Layout, Icon-Leisten, rote Capture-Bubble
- In-App-Store / Account-Funktionen der Offiziellen (falls vorhanden)

## Nächste sinnvolle Desktop-Schritte (aus diesem Inventar)

1. **Anzahl + geschätzte Zeit** am Live-Stack / Tele
2. **Fokusposition** anzeigen (+ optional Unendlich)
3. **Obligatorische Kalibrierung**-Toggle
4. **Foto-Format** FITS/TIFF + Vorschau-Modus, sofern SDK es hergibt
5. Atlas: größerer Katalog / Suche; später FOV-Viewfinder; Mosaik erst danach
6. Aufnahme-Modi (Deep Sky / Sonnensystem / …) als klare Desktop-Workflows, nicht als Mobile-Grid

Screenshots liegen außerhalb des Repos (Cursor-Assets vom Chat). Bei Bedarf später nach `docs/ref-screens/` kopieren.
