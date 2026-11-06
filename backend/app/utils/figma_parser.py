# The Regex to Parse It
import re
from urllib.parse import urlparse, parse_qs

def parse_figma_url(url: str) -> tuple[str, str | None]:
    """
    Extracts the file_key and optional node_id from a Figma URL.
    """
    file_match = re.search(r"figma\.com/(?:file|design|board)/([a-zA-Z0-9]+)", url)
    if not file_match:
        raise ValueError("Invalid Figma URL: Could not find file key.")
    file_key = file_match.group(1)

    parsed = urlparse(url)
    query_params = parse_qs(parsed.query)
    
    node_id = None
    if "node-id" in query_params:
        raw_node = query_params["node-id"][0]
        node_id = raw_node.replace("-", ":")

    return file_key, node_id