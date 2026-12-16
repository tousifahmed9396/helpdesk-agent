import asyncio
import sys
from langchain_mcp_adapters.client import MultiServerMCPClient


async def main():
    client = MultiServerMCPClient(
        {
            'helpdesk': {
                'command': sys.executable,
                'args': ['src/mcp_server/server.py'],
                'transport': 'stdio',
            }
        }
    )
    tools = await client.get_tools()
    print('Reported MCP tools:', [t.name for t in tools])

    get_ticket = next(t for t in tools if t.name == 'get_ticket')
    print('get_ticket(1):', await get_ticket.ainvoke({'ticket_id': 1}))

    check_service = next(t for t in tools if t.name == 'check_service')
    print('check_service():', await check_service.ainvoke({}))


if __name__ == '__main__':
    asyncio.run(main())
