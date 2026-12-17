# Discord-bot (24/7). Build: docker build -t vvv-bot .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY src/ src/
RUN useradd --create-home vvv
USER vvv

CMD ["python", "-m", "src.bot.main"]
