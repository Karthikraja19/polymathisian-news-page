# POLYMATHISIAN V2 — Start Local Newsroom (FastAPI :8000 + Node.js :3000)
Write-Host "Starting POLYMATHISIAN V2 Local Intelligence Service on http://127.0.0.1:8000 ..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "conda activate polymathisian; python -m uvicorn intelligence.main:app --host 127.0.0.1 --port 8000"

Write-Host "Starting POLYMATHISIAN Node.js + React App on http://localhost:3000 ..."
npm run dev
