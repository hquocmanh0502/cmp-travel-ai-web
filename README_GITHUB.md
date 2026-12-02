# 🌟 CMP Travel - AI-Powered Travel Platform

A travel booking platform with a trip planner (Smart Tour) that chains real tour departures into multi-city trips, and an AI agent chatbot (LangGraph) that answers with live prices and availability.

![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)
![Node.js](https://img.shields.io/badge/Node.js-v18+-green.svg)
![React](https://img.shields.io/badge/React-18+-61dafb.svg)

## ✨ Features

- 🧭 **Smart Tour** - chains 1-3 whole tours into one trip (constrained DFS over real departures, time zones, transfer legs) and ranks them with an explainable 8-criteria score
- 🤖 **AI Chatbot** - LangGraph agent with 8 tools over the real pricing/booking services, RAG over blogs and guides, a verifier that blocks invented amounts, and long-term preference memory
- 🏨 **Hotel Booking** - Comprehensive hotel search and booking system
- 🗺️ **Tour Management** - Tour packages with detailed itineraries
- 👤 **User Management** - Registration, authentication, and profile management
- 💳 **Payment Integration** - PayOS and bank transfer support
- 📱 **Responsive Design** - Mobile-friendly interface
- 🎛️ **Admin Dashboard** - React-based admin panel with analytics

## 🏗️ Architecture

```
├── backend/          # Node.js Express API server (Port 3000)
├── backend/chat/     # LangGraph chatbot (ingestion + retrieval graphs)
├── frontend/         # Static HTML/CSS/JS website, served by the backend
├── travelie_dashboard/ # React admin dashboard (Port 5173)
└── data/            # Sample data and knowledge base
```

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- MongoDB Atlas account
- OpenAI API key

### 1. Clone Repository
```bash
git clone https://github.com/hquocmanh0502/cmp-travel-ai-web.git
cd cmp-travel-ai-web
```

### 2. Environment Setup
```bash
# Backend configuration
cp backend/.env.example backend/.env
# Edit backend/.env with your credentials
```

### 3. Install Dependencies
```bash
# Backend
cd backend && npm install

# Dashboard
cd ../travelie_dashboard && npm install
```

### 4. Start Services
```bash
# Automatic startup (Windows)
.\start_all.bat

# Or start services manually:
# Terminal 1: cd backend && npm start          (API + website + chatbot + Smart Tour)
# Terminal 2: cd travelie_dashboard && npm run dev
```

### 5. Access Application
- 🌐 **Main Website:** http://localhost:3000
- 🧭 **Smart Tour:** http://localhost:3000/smart-tour.html
- 🎛️ **Admin Dashboard:** http://localhost:5173
- 📡 **Backend API:** http://localhost:3000/api

## 📋 Environment Variables

Create `backend/.env` file:

```env
# Database
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/database

# Payment (PayOS)
PAYOS_CLIENT_ID=your_client_id
PAYOS_API_KEY=your_api_key
PAYOS_CHECKSUM_KEY=your_checksum_key

# AI Chatbot
OPENAI_API_KEY=sk-proj-your_openai_api_key
```

## 🤖 AI Chatbot Features

- **Agent + tools** (LangGraph): search tours, quote prices, plan trips via Smart Tour, check seats, refund policy, guides
- **Verifier node**: every amount in the answer must come from a tool result
- **RAG** over blogs and travel guides (OpenAI embeddings in MongoDB, keyword fallback)
- **Memory**: conversation checkpoints (MongoDB) + scored, decaying user preferences
- **Reliability**: retries, timeouts, Vietnamese/English per turn

## 🛠️ Technology Stack

### Backend
- **Node.js** + Express.js
- **MongoDB** with Mongoose ODM
- **JWT** authentication
- **PayOS** payment gateway

### Frontend
- **Vanilla JavaScript** + HTML5/CSS3
- **Responsive Design** with CSS Grid/Flexbox
- **RESTful API** integration

### AI Chatbot
- **LangGraph.js** + LangChain, OpenAI models
- **MongoDB** for chunks, checkpoints and memory store

### Admin Dashboard
- **React** 18 + Vite
- **Tailwind CSS** for styling
- **Axios** for API calls
- **React Router** for navigation

## 📁 Project Structure

```
cmp-travel-ai-web/
├── backend/
│   ├── controllers/     # API route handlers
│   ├── models/         # MongoDB schemas
│   ├── routes/         # Express routes
│   ├── middleware/     # Auth & validation
│   └── config/         # Database & payment config
├── frontend/
│   ├── css/            # Stylesheets
│   ├── js/             # JavaScript modules
│   ├── images/         # Static assets
│   └── *.html          # Page templates
└── travelie_dashboard/
    ├── src/            # React components
    ├── public/         # Static assets
    └── package.json
```

## 🚀 Deployment

### Development
```bash
.\start_all.bat  # Windows
# or
./start_all.sh   # Linux/Mac
```

### Production
1. Set environment variables
2. Build React dashboard: `cd travelie_dashboard && npm run build`
3. Use PM2 for process management
4. Configure nginx reverse proxy
5. Set up SSL certificates

## 📖 API Documentation

### Backend API (Port 3000)
- `GET /api/tours` - Get all tours
- `GET /api/hotels` - Get all hotels
- `POST /api/bookings` - Create booking
- `POST /api/auth/login` - User authentication

### AI
- `POST /api/smart-tour/plan` - Plan trips (Smart Tour)
- `POST /api/chatbot/message` - Chat with the agent (SSE)

## 🤝 Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 👥 Authors

- **Hoàng Quốc Mạnh** - *Full Stack Developer* - [@hquocmanh0502](https://github.com/hquocmanh0502)

## 🙏 Acknowledgments

- OpenAI for GPT API
- PayOS for payment integration
- MongoDB Atlas for database hosting
- Vercel for deployment platform

---

⭐ **Star this repository if you find it helpful!**