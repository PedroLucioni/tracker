#!/usr/bin/env node
import { connect, printCliError } from '../dist/cli.js'

await connect(process.argv.slice(2)).catch(printCliError)
