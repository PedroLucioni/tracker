#!/usr/bin/env node
import { disconnect, printCliError } from '../dist/cli.js'

await disconnect().catch(printCliError)
