import os
from mcp.server.fastmcp import FastMCP

try:
    from src.mcp_server.ticket_tools import lookup_ticket, service_status
except ImportError:
    from ticket_tools import lookup_ticket, service_status

mcp = FastMCP('helpdesk-tools')


@mcp.tool()
def get_ticket(ticket_id: int) -> dict:
    """Look up a helpdesk ticket by its numeric id."""
    return lookup_ticket(ticket_id)


@mcp.tool()
def check_service() -> dict:
    """Check the status service. Defaults to httpbin.org/bearer and demo-token."""
    url = os.getenv('STATUS_URL', 'https://httpbin.org/bearer')
    token = os.getenv('STATUS_TOKEN', 'demo-token')
    return service_status(url, token)


if __name__ == '__main__':
    mcp.run()
