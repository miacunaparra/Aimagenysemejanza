#!/bin/bash
# Doble clic para armar la carpeta «para-publicar» (la web solo para mirar).
cd "$(dirname "$0")"
python3 publicar.py
open para-publicar 2>/dev/null
