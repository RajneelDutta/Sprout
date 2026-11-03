# Plant Companion

An app experience that helps a person understand and care for a real plant through a character connected to observations of that plant.

## Language

**App companion**:
The character in the app that expresses the state of a linked real plant. It is the user's playful view of the plant, rather than a separate virtual plant to keep alive.
_Avoid_: Digital plant, virtual pet

**Plant condition**:
The app's interpretation of observations about the real plant, such as soil moisture. Playful app actions cannot improve it.
_Avoid_: Pet health

**Companion expression**:
The app companion's appearance and behavior, shaped by plant condition and playful choices such as naming or decoration. It can make the experience personal without changing plant condition.
_Avoid_: Plant condition

**Linked plant**:
The user's real Monstera represented by the app companion in the first version. Its pot and soil provide the context for interpreting readings.
_Avoid_: Plant collection

**Moisture reading**:
A measurement of the linked plant's soil at a particular time. The first version uses moisture readings as its only sensor observation.
_Avoid_: Plant condition

**Plant companion app**:
The phone-friendly web app where the user visits the app companion, sees the linked plant's condition, and records care actions.
_Avoid_: Native app

**Sensor node**:
The small Wi-Fi device beside the linked plant that takes moisture readings and sends them to the plant companion app.
_Avoid_: Manual reading

**Mains-powered sensor node**:
The first sensor node, powered continuously from a nearby wall outlet through a USB charger. It does not depend on a battery.
_Avoid_: Battery-powered sensor node

**Care cue**:
An in-app prompt from the companion to check the linked plant's soil. The first version uses a visible cue rather than a phone notification.
_Avoid_: Automatic watering alert

**Watering event**:
A user-confirmed record of when the linked plant was watered. It provides context for interpreting the moisture-reading history.
_Avoid_: Moisture reading

**Reading schedule**:
The expected interval between moisture readings. The mains-powered first version takes one reading each hour; a later battery-powered node may sleep between them.

**Sensor unavailable**:
The state where the app has not received a recent moisture reading from the sensor node. It is distinct from plant condition and asks the user to check the node's power, connection, or Wi-Fi.
_Avoid_: Thirsty plant

**Baby Monstera**:
The app companion's chosen character form: a small potted Monstera with a face and expressive leaves.
_Avoid_: Generic virtual pet

**Companion name**:
A user-chosen name for the baby Monstera character. It personalizes its expression and care cues without changing the linked plant's condition.

**Learning period**:
The first two or three watering cycles, when the app collects moisture readings and watering events but gives only cautious care cues. It ends after the linked plant's wet and dry pattern is understood.
_Avoid_: Final calibration

**Remote history**:
The linked plant's reading and watering-event history, stored online so the user can view the plant companion app away from home.
_Avoid_: Home-only dashboard

**Plant keeper**:
The signed-in person who owns the linked plant, views its companion app, and records watering events.
_Avoid_: Anonymous visitor

**Companion customization**:
The chosen name and pot colour of the baby Monstera. These personal choices change its presentation but do not change plant condition.
_Avoid_: Care action

**Probe position**:
The fixed location of the moisture-sensor probe in the linked plant's root zone, away from the stem. It remains stable throughout the learning period so readings are comparable.
_Avoid_: Spot check

**Dry node placement**:
The sensor node's location outside the pot and away from water spills, while its moisture probe is inserted into the soil.
_Avoid_: In-pot electronics

**Companion home**:
The main app screen: the baby Monstera, its current care cue, the latest-reading time, a watering-event button, and a seven-day moisture history.

**Pixel-art style**:
The visual direction for the baby Monstera and companion home: deliberate low-resolution shapes and small frame-by-frame expressions inspired by Tamagotchi games.
_Avoid_: Soft illustrated style

**Pot calibration**:
The linked pot's personal wet and dry reference readings, taken after a thorough watering and at the plant keeper's chosen time-to-water point. They translate raw sensor values into the app's moisture percentage.
_Avoid_: Generic moisture threshold

**Home Wi-Fi**:
The plant keeper's 2.4 GHz wireless network, used by the sensor node to send hourly moisture readings.

**Companion state**:
The baby Monstera's sensor-driven expression: happy, watching, thirsty, or out of touch. It communicates either calibrated plant condition, the learning period, or a missing sensor connection.

**Out-of-touch window**:
Three hours without a fresh moisture reading. After this window, the companion shows the out-of-touch state instead of making a claim about plant condition.
