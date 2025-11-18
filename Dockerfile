FROM eclipse-temurin:17-jdk-jammy

# Install system dependencies INCLUDING Audiveris dependencies
RUN apt-get update && apt-get install -y \
    wget \
    unzip \
    tesseract-ocr \
    tesseract-ocr-eng \
    curl \
    libopenjfx-java \
    openjfx \
    python3 \
    python3-pip \
    libasound2 \
    xdg-utils \
    libxrender1 \
    libxtst6 \
    libxi6 \
    file \
    nodejs \
    npm \
    && rm -rf /var/lib/apt/lists/*

# Verify Node and npm
RUN node --version && npm --version

# Copy the Audiveris .deb package
COPY Audiveris-5.7.1-ubuntu24.04-x86_64.deb /tmp/audiveris.deb

# Install Audiveris - ignore all errors from post-install scripts
RUN echo "=== Installing Audiveris ===" && \
    (dpkg -i --force-all /tmp/audiveris.deb || true) && \
    echo "=== Installation complete ===" && \
    echo "=== Searching for installed files ===" && \
    dpkg -L audiveris | head -30 || true && \
    echo "=== Searching for Audiveris binary ===" && \
    find / -name "*audiveris*" -o -name "*Audiveris*" 2>/dev/null | head -20

# Find and symlink Audiveris
RUN echo "=== Creating symlink ===" && \
    AUDIVERIS_BIN=$(dpkg -L audiveris | grep -E "bin/(a|A)udiveris$" | head -1 || true) && \
    echo "Found binary at: $AUDIVERIS_BIN" && \
    if [ -n "$AUDIVERIS_BIN" ] && [ -f "$AUDIVERIS_BIN" ]; then \
        ln -sf "$AUDIVERIS_BIN" /usr/local/bin/audiveris && \
        chmod +x /usr/local/bin/audiveris && \
        echo "Created symlink: /usr/local/bin/audiveris -> $AUDIVERIS_BIN"; \
    else \
        echo "ERROR: Audiveris binary not found in package!"; \
    fi

# Clean up .deb
RUN rm -f /tmp/audiveris.deb

# Verify installation works (non-fatal)
RUN echo "=== Final Verification ===" && \
    ls -la /usr/local/bin/audiveris || true && \
    file /usr/local/bin/audiveris || true && \
    which audiveris || true && \
    readlink -f /usr/local/bin/audiveris || true

# Add to PATH
ENV PATH="/usr/local/bin:${PATH}"

# Install Python dependencies for MusicXML + preprocessing
RUN pip3 install --no-cache-dir music21 Pillow

# Create app directory
WORKDIR /app

# Copy package files
COPY package.json ./

# Install Node dependencies
RUN npm install

# Copy server code
COPY server.js ./

# Copy converter + preprocessor
COPY backend/converter ./backend/converter
COPY backend/preprocess_and_audiveris.py ./backend/preprocess_and_audiveris.py

# Make Python scripts executable
RUN chmod +x ./backend/converter/musicxml_to_events.py && \
    chmod +x ./backend/preprocess_and_audiveris.py

# Create temp directory for file uploads
RUN mkdir -p /tmp/uploads /tmp/output

# Expose port
EXPOSE 8080

# Start server
CMD ["node", "server.js"]

