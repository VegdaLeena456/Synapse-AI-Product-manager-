import re
from urllib.parse import urlparse, parse_qs

def parse_figma_url(url: str) -> tuple[str, str | None]:
    """
    Extracts the file_key and optional node_id from a Figma URL.
    Supports both /file/ and /design/ paths.
    """
    # 1. Extract the File Key
    file_match = re.search(r"figma\.com/(?:file|design|board)/([a-zA-Z0-9]+)", url)
    if not file_match:
        raise ValueError("Invalid Figma URL: Could not find file key.")
    file_key = file_match.group(1)

    # 2. Extract the Node ID (if present)
    parsed = urlparse(url)
    query_params = parse_qs(parsed.query)
    
    node_id = None
    if "node-id" in query_params:
        # Figma uses '-' in URLs but ':' in the API
        # e.g., "3-2" becomes "3:2"
        raw_node = query_params["node-id"][0]
        node_id = raw_node.replace("-", ":")

    return file_key, node_id

url = "https://www.figma.com/design/nlilCTg3D4Hq4c7BzzOq9D/Untitled?node-id=3-2&t=y6esp23Lx74iHCSn-4"

file_key, node_id = parse_figma_url(url)

print(f"File Key: {file_key}")   # Output: nlilCTg3D4Hq4c7BzzOq9D
print(f"Node ID:  {node_id}")    # Output: 3:2