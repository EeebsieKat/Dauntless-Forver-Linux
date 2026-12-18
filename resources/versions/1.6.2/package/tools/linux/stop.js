// Dauntless Forever - Dauntless 1.6.2 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/stop.js - the Linux port of tools/stop.ps1 ("STOP (if something got stuck).bat"): closes every game server
// copy and the two backends this package started. The player's own game window is left alone.
'use strict';
const DF = require('./dfport');
const C = require('./common');

if (DF.playerGame().length > 0) DF.say('Your own game window stays open: close it yourself when you want.');
C.stopEverything(false);
DF.clearPorts([{ proto: 'tcp', lo: C.MetaPort, hi: C.MetaPort }, { proto: 'tcp', lo: C.DeployPort, hi: C.DeployPort }, { proto: 'udp', lo: 8770, hi: 8777 }], { noFail: true });
DF.say('Stopped. Dauntless processes still running: ' + DF.gameProcesses().length + (DF.playerGame().length ? ' (your own game window)' : ''));
