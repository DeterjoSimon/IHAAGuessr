// =====================================================================
//  IHAA Guessr – configuration
// =====================================================================
export const CONFIG = {
  // ---------------------------------------------------------------
  //  Shared game server (so phones + admin see the same game).
  //  Default: HiveMQ's free public MQTT broker – no account needed.
  //  `topic` is this game's private channel on that shared server;
  //  change it to any other random text to start completely fresh.
  //  Add ?demo to the page address to test offline in one browser.
  // ---------------------------------------------------------------
  mqtt: {
    url: 'wss://broker.hivemq.com:8884/mqtt',
    topic: 'ihaa-guessr/fvpgko6ka94w773p',
  },

  // Optional alternative: Firebase Realtime Database (see README.md).
  // When set, it is used instead of the MQTT server above.
  firebase: null,
  // firebase: {
  //   apiKey: "…",
  //   authDomain: "your-project.firebaseapp.com",
  //   databaseURL: "https://your-project-default-rtdb.europe-west1.firebasedatabase.app",
  //   projectId: "your-project",
  //   appId: "…",
  // },

  // Password for admin.html (kept simple on purpose: it is visible in the page source).
  adminPassword: "ihaa-admin",

  // Number of pictures / pins per game.
  pinCount: 9,

  // Scoring, in map units (1 unit = 1 pixel of docs/sketch.jpg; one E-room is ~55 units wide).
  //  distance <= perfectRadius  -> 100 points
  //  distance >= zeroRadius     -> 0 points
  //  in between                 -> linear
  scoring: {
    perfectRadius: 18,
    zeroRadius: 400,
  },
};
