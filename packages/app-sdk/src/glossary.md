# Glossary

Sanctum's nouns in each language, so every screen, app and words module
calls a thing the same. Where Apple's German has a term, Sanctum uses it.

## How German is written

- Sanctum says "du": "Du kannst das später in den Einstellungen ändern."
- Nouns start with a capital and nothing else does, apart from the start of
  a sentence. There is no Title Case: "Rooms and Floors" is "Räume und
  Etagen".
- What people typed is never translated: a room called "Office" stays
  "Office". Brands keep their names: Sanctum, Zigbee, ESPHome, Ollama.
- A device's automatic name is its room's name as typed, then its type's
  noun, numbered from 2 like the English: "Office Licht", "Office Licht 2".
  Only its first letter is made a capital.
- A word that is the same in both languages is listed in the
  untranslated-entry test (`test/untranslated.test.ts`).

## The home

| English      | German           | Gender, plural             |
| ------------ | ---------------- | -------------------------- |
| Home         | Zuhause          | neuter                     |
| Room         | Raum             | masculine, Räume           |
| Floor        | Etage            | feminine, Etagen           |
| Device       | Gerät            | neuter, Geräte             |
| Mood         | Stimmung         | feminine, Stimmungen       |
| Automation   | Automation       | feminine, Automationen     |
| App          | App              | feminine, Apps             |
| Settings     | Einstellungen    | plural                     |
| AI agent     | KI-Agent         | masculine, KI-Agenten      |
| AI model     | KI-Modell        | neuter, KI-Modelle         |
| Wake word    | Aktivierungswort | neuter, Aktivierungswörter |
| Conversation | Konversation     | feminine, Konversationen   |
| Archived     | Archiv           | neuter (the place)         |
| Fast command | Schnellbefehl    | masculine, Schnellbefehle  |
| Room summary | Raumübersicht    | feminine, Raumübersichten  |

## Where an AI model runs

Only these two: Local runs on Sanctum or a computer in the home, Cloud with
a provider online, an Ollama model passed on to ollama.com included.

| English | German |
| ------- | ------ |
| Local   | Lokal  |
| Cloud   | Cloud  |

## Device types

| English            | German                  | Gender, plural                       |
| ------------------ | ----------------------- | ------------------------------------ |
| Light              | Licht                   | neuter, Lichter                      |
| Thermostat         | Thermostat              | masculine, Thermostate               |
| Smart speaker      | Smarter Lautsprecher    | masculine, Lautsprecher              |
| Speaker            | Lautsprecher            | masculine, Lautsprecher              |
| Media player       | Mediaplayer             | masculine, Mediaplayer               |
| TV                 | Fernseher               | masculine, Fernseher                 |
| Plug               | Steckdose               | feminine, Steckdosen                 |
| Switch             | Schalter                | masculine, Schalter                  |
| Air purifier       | Luftreiniger            | masculine, Luftreiniger              |
| Coffee machine     | Kaffeemaschine          | feminine, Kaffeemaschinen            |
| Dehumidifier       | Luftentfeuchter         | masculine, Luftentfeuchter           |
| Fan                | Ventilator              | masculine, Ventilatoren              |
| Heater             | Heizgerät               | neuter, Heizgeräte                   |
| Dishwasher         | Geschirrspüler          | masculine, Geschirrspüler            |
| Dryer              | Trockner                | masculine, Trockner                  |
| Washing machine    | Waschmaschine           | feminine, Waschmaschinen             |
| Freezer            | Gefrierschrank          | masculine, Gefrierschränke           |
| Fridge             | Kühlschrank             | masculine, Kühlschränke              |
| Router             | Router                  | masculine, Router                    |
| Appliance          | Gerät                   | neuter, Geräte                       |
| Always-on device   | Ständig laufendes Gerät | neuter, Geräte                       |
| Button             | Taster                  | masculine, Taster                    |
| Motion sensor      | Bewegungssensor         | masculine, Bewegungssensoren         |
| Contact sensor     | Kontaktsensor           | masculine, Kontaktsensoren           |
| Door               | Tür                     | feminine, Türen                      |
| Window             | Fenster                 | neuter, Fenster                      |
| Sensor             | Sensor                  | masculine, Sensoren                  |
| Temperature sensor | Temperatursensor        | masculine, Temperatursensoren        |
| Humidity sensor    | Luftfeuchtigkeitssensor | masculine, Luftfeuchtigkeitssensoren |
| Light sensor       | Lichtsensor             | masculine, Lichtsensoren             |
| Environment sensor | Umgebungssensor         | masculine, Umgebungssensoren         |
| Unknown device     | Unbekanntes Gerät       | neuter, Unbekannte Geräte            |

## What a plug is shown as

The groups of Show as. Always on is a fridge, a freezer, a router or an
always-on device: what must never be turned off by accident.

| English    | German   |
| ---------- | -------- |
| Light      | Licht    |
| Appliances | Geräte   |
| Always on  | Immer an |

## What a device draws

| English                    | German                  | Gender, plural         |
| -------------------------- | ----------------------- | ---------------------- |
| Power meter                | Strommesser             | masculine, Strommesser |
| Energy                     | Energie                 | feminine               |
| Using 42 W, what it draws  | Verbraucht 42 W         |                        |
| Not using power, under 1 W | Verbraucht keinen Strom |                        |

## What a machine is doing

A washing machine, a dryer or a dishwasher, from its plug's power.

| English                         | German                  |
| ------------------------------- | ----------------------- |
| Running · 42 min                | Läuft · 42 Min.         |
| Finished                        | Fertig                  |
| Not running                     | Läuft nicht             |
| Finished at 14:32               | Um 14:32 fertig         |
| Ran for 1 h 12 min              | Lief 1 Std. 12 Min.     |
| Running and finished (settings) | Läuft und fertig        |
| Running above                   | Läuft über              |
| Finished below                  | Fertig unter            |
| Finished after                  | Fertig nach             |
| Use defaults                    | Standardwerte verwenden |
| Starts (in Automations)         | Startet                 |
| Finishes (in Automations)       | Ist fertig              |

## Categories

| English     | German     |
| ----------- | ---------- |
| Lights      | Licht      |
| Switches    | Schalter   |
| Environment | Umgebung   |
| Security    | Sicherheit |
| Media       | Medien     |
| Buttons     | Taster     |

## Settings

| English       | German              |
| ------------- | ------------------- |
| Reduce motion | Bewegung reduzieren |
