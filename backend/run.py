import os

from app import create_app

app = create_app()

if __name__ == "__main__":
    # Development server only. Debug mode and network-wide listening are opt-in;
    # use a production WSGI server (gunicorn, waitress) for any shared deployment.
    app.run(
        host=os.getenv("FLASK_RUN_HOST", "127.0.0.1"),
        port=int(os.getenv("FLASK_RUN_PORT", "5000")),
        debug=os.getenv("FLASK_DEBUG", "0") == "1",
    )
