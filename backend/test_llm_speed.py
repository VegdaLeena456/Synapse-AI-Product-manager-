import time
import requests

# Your current tunnel URL (it changes every time you restart cloudflared)
OLLAMA_URL = "https://warm-natural-entity-exceptional.trycloudflare.com"
MODEL = "qwen3:8b"
NS = 1e9  # Ollama reports durations in nanoseconds


def run(think: bool):
    start = time.time()
    r = requests.post(
        f"{OLLAMA_URL}/api/chat",
        json={
            "model": MODEL,
            "messages": [
                {"role": "user", "content": "Explain what an API is in 3 sentences."}
            ],
            "stream": False,
            "think": think,
            "keep_alive": -1,  # keep the model loaded
        },
        timeout=300,
    )
    r.raise_for_status()
    data = r.json()
    total = time.time() - start

    tokens = data.get("eval_count", 0)
    gen_seconds = data.get("eval_duration", 0) / NS
    speed = tokens / gen_seconds if gen_seconds else 0

    print(f"--- think={think} ---")
    print(f"total round trip : {total:.1f}s")
    print(f"model load       : {data.get('load_duration', 0) / NS:.1f}s")
    print(f"prompt processing: {data.get('prompt_eval_duration', 0) / NS:.1f}s")
    print(f"generation       : {gen_seconds:.1f}s for {tokens} tokens ({speed:.0f} tok/s)")


run(think=True)   # first call also includes model load time
run(think=False)  # warm model, no thinking