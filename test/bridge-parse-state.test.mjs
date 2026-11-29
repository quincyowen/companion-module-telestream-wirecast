import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../bridge/wirecast-bridge.mjs'

// AppleScript output with Windows line endings: two documents, two layers, one shot for layer 1
// and one SHOT line for a layer (9) that does not exist.
const TEXT =
	'DOCNAME\tSunday.wcst\r\nDOCNAME\tRehearsal\r\nDOC\tSunday.wcst\t7\tfalse\ttrue\tnormal\t\r\n' +
	'LAYER\t1\tCameras\t11\tWide\t\t\r\nLAYER\t2\tTitles\t\t\t21\tLower Third\r\n' +
	'SHOT\t1\t11\tWide\tfalse\r\nSHOT\t9\t99\tOrphan\tfalse\r\n'

// Tests go below this line.
