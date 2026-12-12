// =====================================================================
//  IHAA Guessr – configuration
// =====================================================================
export const CONFIG = {
  // ---------------------------------------------------------------
  //  Shared database (needed so phones + admin see the same game).
  //  Paste your Firebase web app config here – see README.md.
  //  While this is null the game runs in LOCAL DEMO MODE: everything
  //  is stored in this browser only (good for testing in two tabs).
  // ---------------------------------------------------------------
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
  pinCount: 10,

  // Scoring, in map units (1 unit = 1 pixel of docs/sketch.jpg; one E-room is ~55 units wide).
  //  distance <= perfectRadius  -> 100 points
  //  distance >= zeroRadius     -> 0 points
  //  in between                 -> linear
  scoring: {
    perfectRadius: 18,
    zeroRadius: 400,
  },
};
