# POLYMATHISIAN V2 — Windows 11 Local Setup (Python 3.11 + Miniconda + Ollama)
$ErrorActionPreference = "Stop"

Write-Host "1/4 Creating Conda environment 'polymathisian' (Python 3.11)..."
conda create -n polymathisian python=3.11 -y
conda activate polymathisian

Write-Host "2/4 Installing local NLP dependencies (no Gemini/GPT SDK)..."
pip install -r intelligence\requirements.txt
python -m spacy download en_core_web_sm

Write-Host "3/4 Pulling Qwen 2.5 3B Instruct into Ollama..."
ollama pull qwen2.5:3b

Write-Host "4/4 Migrating legacy JSON data (if present) into SQLite..."
python scripts\migrate_json_to_sqlite.py

Write-Host "Setup complete. Run scripts\start_local.ps1 to launch POLYMATHISIAN V2."
