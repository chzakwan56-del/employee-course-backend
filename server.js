const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const { Sequelize, DataTypes, Op } = require("sequelize");

const app = express();

// CORS configuration for production - allow all origins
const allowedOrigins = [
  "http://localhost:3000",
  process.env.FRONTEND_URL
].filter(Boolean);

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);
        
        // Allow all origins in production
        if (process.env.NODE_ENV === 'production') {
            return callback(null, true);
        }
        
        // In development, check against allowed origins
        if (allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true
}));

app.use(bodyParser.json());

// Database configuration with environment variables
const dbConfig = {
    database: process.env.DB_NAME || "attendance",
    username: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "Led25521@",
    host: process.env.DB_HOST || "191.101.81.73",
    dialect: "mysql"
};

// Connect to attendance DB
const sequelize = new Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, {
    host: dbConfig.host,
    dialect: dbConfig.dialect,
    logging: process.env.NODE_ENV === 'production' ? false : console.log
});

// Models
const User = sequelize.define("User", {
    name: { type: DataTypes.STRING, allowNull: false },
    username: { type: DataTypes.STRING, allowNull: false },
    password: { type: DataTypes.STRING, allowNull: false },
    type: { type: DataTypes.ENUM("admin", "user"), allowNull: false },
    created_at: { type: DataTypes.DATE, defaultValue: Sequelize.NOW },
    leaves: { type: DataTypes.INTEGER }
}, {
    tableName: "users",
    timestamps: false
});

const Module = sequelize.define("Module", {
    title: { type: DataTypes.STRING, allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false }
}, {
    tableName: "modules",
    timestamps: false
});

const UserModule = sequelize.define("UserModule", {
    completion_date: { type: DataTypes.DATE, allowNull: true }
}, {
    tableName: "user_modules",
    timestamps: false
});

// New model to track PDF views
const PDFView = sequelize.define("PDFView", {
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    module_id: { type: DataTypes.INTEGER, allowNull: false },
    pdf_path: { type: DataTypes.STRING, allowNull: false },
    viewed_at: { type: DataTypes.DATE, defaultValue: Sequelize.NOW }
}, {
    tableName: "pdf_views",
    timestamps: false
});

// Associations
User.belongsToMany(Module, { through: UserModule, foreignKey: "user_id" });
Module.belongsToMany(User, { through: UserModule, foreignKey: "module_id" });

// PDF views associations
PDFView.belongsTo(User, { foreignKey: "user_id" });
PDFView.belongsTo(Module, { foreignKey: "module_id" });

// Sync new tables without touching existing users
sequelize.sync({ alter: true });

// Create default modules if they don't exist
async function createDefaultModules() {
    const defaultModules = [
        { title: "Health and Safety Awareness", description: "Essential health and safety training for all employees" },
        { title: "COSHH Training", description: "Control of Substances Hazardous to Health training" },
        { title: "Manual Handling", description: "Safe manual handling techniques and procedures" },
        { title: "PPE Training", description: "Personal Protective Equipment usage and maintenance" },
        { title: "Slip, Trips and Falls Prevention", description: "Preventing workplace accidents and injuries" },
        { title: "Fire Safety", description: "Fire prevention and emergency procedures" },
        { title: "First Aid Awareness", description: "Basic first aid knowledge and procedures" },
        { title: "Workplace Ergonomics", description: "Proper workstation setup and ergonomic practices" },
        { title: "Chemical Safety", description: "Safe handling and storage of chemicals" },
        { title: "Emergency Procedures", description: "Emergency response and evacuation procedures" }
    ];

    for (const moduleData of defaultModules) {
        const exists = await Module.findOne({ where: { title: moduleData.title } });
        if (!exists) {
            await Module.create(moduleData);
            console.log(`Created module: ${moduleData.title}`);
        }
    }
}

// Run default module creation
//createDefaultModules();

// Helper functions
async function assignAllModulesToUser(userId) {
    const modules = await Module.findAll();
    for (let m of modules) {
        const exists = await UserModule.findOne({ where: { user_id: userId, module_id: m.id } });
        if (!exists) {
            await UserModule.create({ user_id: userId, module_id: m.id, completion_date: null });
        }
    }
}

async function assignModuleToAllUsers(moduleId) {
    const users = await User.findAll({ where: { type: "user" } });
    for (let u of users) {
        const exists = await UserModule.findOne({ where: { user_id: u.id, module_id: moduleId } });
        if (!exists) {
            await UserModule.create({ user_id: u.id, module_id: moduleId, completion_date: null });
        }
    }
}

async function populateMissingUserModules() {
    const users = await User.findAll({ where: { type: "user" } });
    const modules = await Module.findAll();
    for (let u of users) {
        for (let m of modules) {
            const exists = await UserModule.findOne({ where: { user_id: u.id, module_id: m.id } });
            if (!exists) {
                await UserModule.create({ user_id: u.id, module_id: m.id, completion_date: null });
            }
        }
    }
}

// Run once if you need to fill missing records in existing DB
populateMissingUserModules();
 
// Debug: Log all modules on startup
sequelize.authenticate().then(() => {
    console.log('Database connected successfully');
    Module.findAll().then(modules => {
        console.log(`Found ${modules.length} modules in database:`, modules.map(m => ({ id: m.id, title: m.title })));
    });
}).catch(err => {
    console.error('Database connection failed:', err);
});

/**
 * LOGIN ROUTE
 */
app.post("/login", async (req, res) => {
    const { username, password } = req.body;

    try {
        const user = await User.findOne({ where: { username, password } });

        if (!user) {
            return res.status(401).json({ message: "Invalid username or password" });
        }

        res.json({
            id: user.id,
            name: user.name,
            type: user.type
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Server error" });
    }
});

/**
 * CREATE NEW USER
 */
app.post("/users", async (req, res) => {
    try {
        const { name, username, password, type } = req.body;
        const newUser = await User.create({ name, username, password, type });
        if (type === "user") {
            await assignAllModulesToUser(newUser.id);
        }
        res.json(newUser);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

app.get("/dashboard-stats", async (req, res) => {
    try {
        const totalEmployees = await User.count({ where: { type: "user" } });

        const allUsers = await User.findAll({
            where: { type: "user" },
            include: {
                model: Module,
                through: { attributes: ["completion_date"] }
            }
        });

        let startedTraining = 0;
        let completedTraining = 0;

        allUsers.forEach(user => {
            const modules = user.Modules || [];
            const completedModules = modules.filter(m => m.UserModule?.completion_date).length;

            if (completedModules > 0 && completedModules < modules.length) {
                startedTraining++;
            } else if (completedModules === modules.length && modules.length > 0) {
                completedTraining++;
            }
        });

        res.json({ totalEmployees, startedTraining, completedTraining });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error fetching stats" });
    }
});

app.get("/dashboard-completion", async (req, res) => {
    try {
        const totalEmployees = await User.count({ where: { type: "user" } });

        const allUsers = await User.findAll({
            where: { type: "user" },
            include: {
                model: Module,
                through: { attributes: ["completion_date"] }
            }
        });

        let completedTraining = 0;

        allUsers.forEach(user => {
            const modules = user.Modules || [];
            const completedModules = modules.filter(m => m.UserModule?.completion_date).length;

            if (modules.length > 0 && completedModules === modules.length) {
                completedTraining++;
            }
        });

        res.json({
            completed: completedTraining,
            notCompleted: totalEmployees - completedTraining
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error fetching completion stats" });
    }
});

app.get("/module-progress", async (req, res) => {
    try {
        const modules = await Module.findAll({
            include: {
                model: User,
                where: { type: "user" },
                required: false,
                through: { attributes: ["completion_date"] }
            }
        });

        const data = modules.map(module => {
            const totalEmployees = module.Users.length;
            const completedCount = module.Users.filter(u => u.UserModule?.completion_date).length;
            const pendingCount = totalEmployees - completedCount;

            return {
                title: module.title,
                completed: completedCount,
                pending: pendingCount
            };
        });

        res.json(data);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error fetching module progress" });
    }
});


/**
 * CREATE NEW MODULE
 */
app.post("/modules", async (req, res) => {
    try {
        const { title, description } = req.body;
        const newModule = await Module.create({ title, description });
        await assignModuleToAllUsers(newModule.id);
        res.json(newModule);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// Existing routes
app.get("/users", async (req, res) => {
    const users = await User.findAll({ where: { type: "user" } });
    res.json(users);
});

app.get("/modules", async (req, res) => {
    try {
        const modules = await Module.findAll();
        console.log(`Returning ${modules.length} modules`);
        res.json(modules);
    } catch (error) {
        console.error("Error fetching modules:", error);
        res.status(500).json({ message: error.message });
    }
});

app.get("/user/:id/modules", async (req, res) => {
    const user = await User.findByPk(req.params.id, {
        include: Module
    });
    res.json(user);
});

app.post("/complete-module", async (req, res) => {
    const { userId, moduleId } = req.body;
    await UserModule.update(
        { completion_date: new Date() },
        { where: { user_id: userId, module_id: moduleId } }
    );
    res.json({ message: "Module completed" });
});

app.get("/stats", async (req, res) => {
    const stats = await UserModule.findAll({
        where: { completion_date: { [Op.ne]: null } }
    });
    res.json(stats);
});

app.get("/leaderboard", async (req, res) => {
    try {
        const users = await User.findAll({
            where: { type: "user" },
            include: {
                model: Module,
                through: { attributes: ["completion_date"] }
            }
        });
        const leaderboard = users.map(user => {
            const completed = (user.Modules || []).filter(m => m.UserModule?.completion_date).length;
            return {
                id: user.id,
                name: user.name,
                completed
            };
        }).sort((a, b) => b.completed - a.completed);
        res.json(leaderboard);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
