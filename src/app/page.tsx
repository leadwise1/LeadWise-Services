import EmployerMarquee from "../components/EmployerMarquee";
import React from 'react';
import Image from 'next/image';
import type { Metadata } from "next";
import {
  FileText,
  Cloud,
  CheckCircle,
  ArrowRight,
  Cpu,
  ShieldCheck,
  Zap,
  Compass,
  Layers,
  Activity,
  AlertTriangle,
  BrainCircuit,
  MessageSquare,
  BarChart,
  Users,
  Briefcase,
  Target,
  GraduationCap,
  Sparkles,
  MapPin
} from "lucide-react";

export const metadata: Metadata = {
  title: "LeadWise Foundation | The Career Transition System",
  description: "From Learning to Earning. Most platforms stop at certification. LeadWise continues the journey. We combine Google Career Certificates, AI-assisted mentoring, interview simulations, and workforce readiness support into a structured pathway that helps learners transform new skills into career opportunities.",
};

export default function HomePage() {
  return (
    <div className="min-h-screen w-full bg-[#0c0c0e] bg-[radial-gradient(ellipse_at_top,_#1a102b_0%,_#0c0c0e_100%)] text-white font-sans selection:bg-[#A855F7] selection:text-black">
      
      {/* --- NAVBAR --- */}
      <nav className="border-b border-white/10 bg-[#0c0c0e]/70 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <a href="/" className="flex items-center gap-2">
            <img src="/logolw.jpg" alt="LeadWise Logo" className="w-8 h-8 rounded-lg object-cover" />
            <span className="font-bold text-white text-lg tracking-tight">LeadWise Foundation</span>
          </a>
          <div className="hidden md:flex items-center gap-8 text-sm font-medium">
            <a href="/" className="text-[#C084FC]">
              Home
            </a>
            <a href="/resume" className="text-gray-400 hover:text-white transition">
              Resume Builder
            </a>
            <a href="/cover-letter" className="text-gray-400 hover:text-white transition">
              Cover Letter
            </a>
            <a href="/forum" className="text-gray-400 hover:text-white transition">
              LW Learning Hub
            </a>
            <a href="/pathfinder" className="text-gray-400 hover:text-white transition flex items-center gap-1">
              <Compass size={14} className="text-[#A855F7]" /> Pathfinder
            </a>
            <a href="https://blog.letsleadwise.org" className="text-gray-400 hover:text-white transition">
              Blog
            </a>
            <a href="/forum" className="text-gray-400 hover:text-white transition">
              Community
            </a>
            <a 
              href="https://donation.letsleadwise.org" 
              className="bg-[#A855F7] text-black px-5 py-2 rounded-full font-bold hover:bg-white transition-colors shadow-[0_0_15px_rgba(168,85,247,0.4)]"
            >
              Donate Now
            </a>
          </div>
        </div>
      </nav>

      <main id="main-content">

      {/* --- HERO SECTION --- */}
      <section className="relative min-h-[85vh] flex flex-col items-center justify-center px-4 py-20 overflow-hidden">
        {/* Background Glows */}
        <div className="absolute top-20 left-1/2 -translate-x-1/2 w-[700px] h-[600px] bg-[#A855F7] rounded-full blur-[180px] opacity-15 pointer-events-none"></div>

        <div className="max-w-5xl mx-auto z-10 text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#A855F7]/10 border border-[#A855F7]/30 text-[#C084FC] text-sm font-semibold mb-8 animate-fade-in">
            <Compass size={16} /> The Career Transition System
          </div>
          
          <h1 className="text-3xl md:text-6xl font-extrabold mb-8 leading-tight tracking-tight">
            From Learning to Earning <br/>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-white via-[#C084FC] to-[#A855F7]">
             Most platforms stop at certification. LeadWise continues the journey.</span>
          </h1>
          
          <p className="text-xl md:text-2xl mb-12 text-gray-300 font-light tracking-wide max-w-3xl mx-auto leading-relaxed">
            We combine Google Career Certificates, AI-assisted mentoring, interview simulations, and workforce readiness support into a structured pathway that helps learners transform new skills into career opportunities.</p>
          
          <div className="flex flex-col sm:flex-row gap-6 justify-center">
            <a
              href="/forum"
              className="bg-[#A855F7] text-black font-bold px-8 py-4 rounded-xl shadow-[0_0_20px_rgba(168,85,247,0.4)] transition transform hover:-translate-y-1 hover:shadow-[0_0_30px_rgba(168,85,247,0.6)] text-lg flex items-center justify-center gap-3"
            >
              <Cloud size={24} /> Start Free Certification
            </a>
            <a
              href="/pathfinder"
              className="bg-white/10 hover:bg-white/20 text-white font-bold px-8 py-4 rounded-xl border border-white/20 hover:border-[#A855F7] transition transform hover:-translate-y-1 text-lg flex items-center justify-center gap-3 backdrop-blur-md"
            >
              <Compass size={24} className="text-[#C084FC]" /> Explore Career Paths
            </a>
          </div>
        </div>
      </section>
      <EmployerMarquee />

{/* --- SECTION 1: WHAT YOU ARE ENTERING --- */}
      <section className="py-24 px-4 sm:px-6 lg:px-8 relative border-t border-white/5">
        <div className="max-w-7xl mx-auto text-center mb-16">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-500/10 text-blue-300 text-sm font-bold mb-6 border border-blue-500/20">
            <Layers size={18} /> Section 1: What You Are Entering
          </div>
          <h2 className="text-4xl md:text-5xl font-bold mb-6">When you join LeadWise, you are not just enrolling in a course.</h2>
          <p className="text-xl text-gray-400 max-w-3xl mx-auto">You are stepping onto a structured career runway built on three integrated layers designed to get you hired:</p>
          <p className="text-xl md:text-2xl mt-8 text-gray-300 font-light tracking-wide max-w-3xl mx-auto leading-relaxed">
            Learn → Practice → Mentor → Verify → Opportunity → Employment
          </p>
        </div>

        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Layer 1 */}
          <div className="bg-white/5 backdrop-blur-xl border border-white/10 p-8 rounded-3xl hover:border-green-400/50 transition-colors group">
            <div className="w-14 h-14 bg-green-500/20 text-green-400 rounded-2xl flex items-center justify-center mb-6">
              <GraduationCap size={28} />
            </div>
            <h3 className="text-2xl font-bold mb-4 flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-green-400"></span>
              Learning Layer
            </h3>
            <p className="text-gray-400 mb-6 text-sm uppercase tracking-wider font-semibold">(Coursera)</p>
            <ul className="space-y-4 text-gray-300">
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-green-400" /> Google Cybersecurity Certificate</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-green-400" /> Data Analytics Certificate</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-green-400" /> AI Certificate</li>
            </ul>
          </div>

          {/* Layer 2 */}
          <div className="bg-white/5 backdrop-blur-xl border border-white/10 p-8 rounded-3xl hover:border-blue-400/50 transition-colors group">
            <div className="w-14 h-14 bg-blue-500/20 text-blue-400 rounded-2xl flex items-center justify-center mb-6">
              <Activity size={28} />
            </div>
            <h3 className="text-2xl font-bold mb-4 flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-blue-400"></span>
              Program Layer
            </h3>
            <p className="text-gray-400 mb-6 text-sm uppercase tracking-wider font-semibold">(LeadWise Control)</p>
            <ul className="space-y-4 text-gray-300">
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-blue-400" /> Enrollment management</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-blue-400" /> Structured learning pathways</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-blue-400" /> Cohort tracking</li>
            </ul>
          </div>

          {/* Layer 3 */}
          <div className="bg-white/5 backdrop-blur-xl border border-white/10 p-8 rounded-3xl hover:border-purple-400/50 transition-colors group">
            <div className="w-14 h-14 bg-purple-500/20 text-purple-400 rounded-2xl flex items-center justify-center mb-6">
              <Target size={28} />
            </div>
            <h3 className="text-2xl font-bold mb-4 flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-purple-400"></span>
              Readiness Layer
            </h3>
            <p className="text-gray-400 mb-6 text-sm uppercase tracking-wider font-semibold">(Mentoring + Simulation)</p>
            <ul className="space-y-4 text-gray-300">
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-purple-400" /> Live AI mentoring sessions</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-purple-400" /> Interview simulation (Confidence Lab)</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-purple-400" /> Behavioral training feedback</li>
              <li className="flex items-center gap-3"><CheckCircle size={18} className="text-purple-400" /> Career coaching</li>
            </ul>
          </div>
        </div>
      </section>

      {/* --- SECTION 2: WHY MOST LEARNERS FALL OFF --- */}
      <section className="py-24 px-4 sm:px-6 lg:px-8 relative bg-black/30 border-y border-white/5">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
           <div>
             <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-red-500/10 text-red-400 text-sm font-bold mb-6 border border-red-500/20">
               <AlertTriangle size={18} /> Section 2: The Gap
             </div>
             <h2 className="text-4xl md:text-5xl font-bold mb-6">Why Most Learners Fall Off</h2>
             <p className="text-xl text-gray-400 mb-8">Most platforms stop at learning. Learners struggle because:</p>
             
             <div className="space-y-4">
               {[
                 "They complete courses but don’t know what comes next",
                 "They don’t practice interview readiness",
                 "They don’t receive real feedback on performance",
                 "They lack accountability systems"
               ].map((text, i) => (
                 <div key={i} className="flex gap-4 items-start p-4 rounded-xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                   <div className="mt-0.5 text-red-400"><Zap size={20} /></div>
                   <p className="text-gray-300 text-lg">{text}</p>
                 </div>
               ))}
             </div>
           </div>

           <div className="relative">
             <div className="absolute inset-0 bg-[#A855F7]/15 blur-[100px] rounded-full pointer-events-none"></div>
             <div className="bg-gradient-to-br from-[#A855F7]/20 to-transparent border border-[#A855F7]/30 rounded-3xl p-10 relative backdrop-blur-xl">
                <h3 className="text-3xl font-bold text-white mb-6">👉 LeadWise exists to close THIS gap.</h3>
                <p className="text-xl text-[#C084FC] leading-relaxed">
                   We don’t stop at certification — we convert learning into job readiness through structured practice, mentoring, and employer alignment. </p>
             </div>
           </div>
        </div>
      </section>

      {/* --- SECTION 3: LIVE MENTORING SYSTEM --- */}
      <section className="py-24 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
        {/* Abstract Tech Background */}
        <div className="absolute top-1/2 right-0 -translate-y-1/2 w-96 h-96 bg-[#A855F7]/15 rounded-full blur-[100px] pointer-events-none"></div>
        
        <div className="max-w-7xl mx-auto text-center mb-16">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#A855F7]/10 text-[#C084FC] text-sm font-bold mb-6 border border-[#A855F7]/20">
            <BrainCircuit size={18} /> Section 3: The Engine
          </div>
          <h2 className="text-4xl md:text-5xl font-bold mb-6">Your Live Mentoring System</h2>
          <p className="text-2xl text-[#C084FC] font-light max-w-3xl mx-auto">
            Confidence Lab + AI Simulation Engine
          </p>
        </div>

        <div className="max-w-5xl mx-auto bg-white/5 backdrop-blur-xl border border-white/10 rounded-[2.5rem] p-10 md:p-16 shadow-2xl relative">
           <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
             <div>
               <p className="text-xl text-gray-300 mb-8">
                 Before applying for jobs, learners step into the <strong className="text-white">Confidence Lab</strong> to:
               </p>
               <ul className="space-y-6">
                 {[
                   { icon: <MessageSquare size={24} />, text: "Practice real interview scenarios" },
                   { icon: <Cpu size={24} />, text: "Receive AI feedback on responses" },
                   { icon: <BarChart size={24} />, text: "Improve communication and structure" },
                   { icon: <ShieldCheck size={24} />, text: "Build job readiness confidence" }
                 ].map((item, i) => (
                   <li key={i} className="flex items-center gap-4">
                     <div className="w-12 h-12 bg-purple-500/20 text-purple-400 rounded-xl flex items-center justify-center shrink-0">
                       {item.icon}
                     </div>
                     <span className="text-lg text-white font-medium">{item.text}</span>
                   </li>
                 ))}
               </ul>
             </div>
             
             <div className="bg-[#090A0F]/80 border border-purple-500/30 rounded-3xl p-8 relative">
                <div className="absolute top-4 right-4 flex gap-2">
                  <span className="w-3 h-3 rounded-full bg-red-500"></span>
                  <span className="w-3 h-3 rounded-full bg-yellow-500"></span>
                  <span className="w-3 h-3 rounded-full bg-green-500"></span>
                </div>
                <div className="space-y-4 mt-6">
                  <div className="flex gap-4">
                    <div className="w-10 h-10 rounded-full bg-white/10 shrink-0"></div>
                    <div className="bg-white/10 rounded-2xl rounded-tl-none p-4 text-sm text-gray-300 w-full">
                      <div className="h-2 w-1/3 bg-white/20 rounded mb-2"></div>
                      <div className="h-2 w-full bg-white/10 rounded mb-2"></div>
                      <div className="h-2 w-5/6 bg-white/10 rounded"></div>
                    </div>
                  </div>
                  <div className="flex gap-4 flex-row-reverse">
                    <div className="w-10 h-10 rounded-full bg-purple-500/20 flex items-center justify-center shrink-0">
                      <BrainCircuit size={20} className="text-purple-400" />
                    </div>
                    <div className="bg-purple-500/10 border border-purple-500/20 rounded-2xl rounded-tr-none p-4 text-sm text-gray-300 w-full">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-xs font-bold text-purple-400 uppercase tracking-wider">AI Feedback</span>
                      </div>
                      <div className="h-2 w-full bg-purple-400/20 rounded mb-2"></div>
                      <div className="h-2 w-4/5 bg-purple-400/20 rounded"></div>
                    </div>
                  </div>
                </div>
                <div className="mt-8 text-center text-xl font-bold text-[#C084FC] border-t border-white/10 pt-6">
                  👉 This transforms learning into performance ability.
                </div>
             </div>
           </div>
        </div>
      </section>

      {/* --- PATHFINDER FEATURE SECTION --- */}
      <section className="py-24 px-4 sm:px-6 lg:px-8 relative overflow-hidden border-y border-white/5 bg-[#0c0c0e]">
        {/* Background glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[400px] bg-[#A855F7] rounded-full blur-[200px] opacity-[0.10] pointer-events-none" />

        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center relative z-10">
          {/* Left: copy */}
          <div>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#A855F7]/10 border border-[#A855F7]/30 text-[#C084FC] text-sm font-bold mb-6">
              <Compass size={16} /> New Tool
            </div>
            <h2 className="text-4xl md:text-5xl font-bold mb-6 leading-tight">
              Not sure where to start?{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-white via-[#C084FC] to-[#A855F7]">
                Let the Pathfinder guide you.
              </span>
            </h2>
            <p className="text-xl text-gray-400 mb-8 leading-relaxed">
              Answer a few quick questions and our AI Career Pathfinder matches you to the right job titles, skill roadmaps, and certificates — before you commit to anything.
            </p>

            <div className="space-y-4 mb-10">
              {[
                { icon: <Sparkles size={20} />, title: "AI-Powered Matching", desc: "Get matched to careers based on your strengths & interests" },
                { icon: <MapPin size={20} />, title: "Real Salary Ranges", desc: "See earning potential for every career path" },
                { icon: <Zap size={20} />, title: "Skill Roadmaps", desc: "Know exactly what to learn and in what order" },
              ].map((feat) => (
                <div key={feat.title} className="flex items-start gap-4 p-4 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/8 transition-colors">
                  <div className="w-10 h-10 bg-[#A855F7]/20 text-[#C084FC] rounded-xl flex items-center justify-center shrink-0">
                    {feat.icon}
                  </div>
                  <div>
                    <p className="font-semibold text-white">{feat.title}</p>
                    <p className="text-sm text-gray-400">{feat.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <a
              href="/pathfinder"
              className="inline-flex items-center gap-3 bg-[#A855F7] text-black font-bold px-8 py-4 rounded-xl shadow-[0_0_20px_rgba(168,85,247,0.4)] transition transform hover:-translate-y-1 hover:shadow-[0_0_30px_rgba(168,85,247,0.6)] text-lg"
            >
              <Compass size={22} /> Discover My Career Path
            </a>
          </div>

          {/* Right: preview card */}
          <div className="relative">
            <div className="absolute inset-0 bg-[#A855F7]/10 blur-[80px] rounded-full pointer-events-none" />
            <div className="bg-[#121217]/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 relative">
              {/* Mock terminal header */}
              <div className="flex items-center gap-3 mb-6 pb-4 border-b border-white/10">
                <div className="flex gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-red-500/70" />
                  <span className="w-3 h-3 rounded-full bg-yellow-500/70" />
                  <span className="w-3 h-3 rounded-full bg-green-500/70" />
                </div>
                <span className="text-xs font-mono text-[#C084FC] tracking-widest">LEADWISE_PATHFINDER</span>
                <span className="ml-auto flex items-center gap-1.5 text-xs text-green-400 font-mono">
                  <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" /> SYS_READY
                </span>
              </div>

              <p className="text-xs font-mono text-gray-500 mb-4 tracking-wider">SELECT_USER_PROFILE</p>

              {/* Profile cards */}
              <div className="space-y-2">
                {[
                  { label: "High School Student", desc: "Exploring future majors & tech pathways", active: false },
                  { label: "College / University Student", desc: "Targeting entry-level jobs & internships", active: true },
                  { label: "Career Changer", desc: "Pivoting into a high-growth profession", active: false },
                  { label: "Early Career Professional", desc: "Levelling up towards mid-level titles", active: false },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`p-4 rounded-xl border transition-colors ${
                      item.active
                        ? "bg-[#A855F7]/20 border-[#A855F7]/40"
                        : "bg-white/3 border-white/5 hover:bg-white/8"
                    }`}
                  >
                    <p className={`font-bold text-sm font-mono ${ item.active ? "text-[#C084FC]" : "text-gray-300" }`}>{item.label.toUpperCase()}</p>
                    <p className="text-xs text-gray-500 mt-0.5 font-mono">{item.desc}</p>
                  </div>
                ))}
              </div>

              {/* Match result teaser */}
              <div className="mt-6 p-4 rounded-2xl bg-[#A855F7]/10 border border-[#A855F7]/30">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-mono text-[#C084FC] tracking-widest">TOP MATCH</span>
                  <span className="text-sm font-bold text-[#C084FC] font-mono">91%</span>
                </div>
                <p className="font-black text-white text-lg leading-tight">AI & MACHINE LEARNING ENGINEER</p>
                <p className="text-xs text-gray-400 mt-1 font-mono">$95,000 – $180,000 / yr · +35% Growth</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* --- SECTION 4: HOW IT WORKS --- */}
      <section className="py-24 px-4 sm:px-6 lg:px-8 relative bg-black/20 border-y border-white/5">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#A855F7]/10 text-[#C084FC] text-sm font-bold mb-6 border border-[#A855F7]/20">
              <Compass size={18} /> Section 4: The Process
            </div>
            <h2 className="text-4xl md:text-5xl font-bold mb-6">How The System Works</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
            {[
              { step: 1, title: "Enroll", desc: "LeadWise + Google + Coursera." },
              { step: 2, title: "Learn", desc: "Structured Curriculum + Certification." },
              { step: 3, title: "Practice", desc: "1:1 mentorship from industry professionals (CSR partners and engineers from companies such as Google, Dell, and TI) combined with AI-powered interview simulation and STAR-based feedback in the Confidence Lab." },
              { step: 4, title: "Prepare", desc: "ATS Optimized Resume With Cover Letter, Job Readiness Checklist, And Career Coaching." },
              { step: 5, title: "Transition", desc: "Learner Becomes Job-Ready and Enters Employment Pipeline." }
            ].map((item, i) => (
              <div key={i} className="relative group">
                <div className="bg-white/5 border border-white/10 p-6 rounded-3xl h-full hover:bg-white/10 hover:border-[#A855F7]/50 transition-all z-10 relative">
                  <div className="text-[#C084FC] font-black text-5xl mb-4 opacity-30 group-hover:opacity-100 transition-opacity">0{item.step}</div>
                  <h3 className="text-xl font-bold mb-3 text-white">{item.title}</h3>
                  <p className="text-sm text-gray-400">{item.desc}</p>
                </div>
                {/* Connecting Line for md+ screens */}
                {i < 4 && (
                  <div className="hidden md:block absolute top-1/2 right-0 w-6 h-px bg-white/20 translate-x-full z-0"></div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --- SECTION 5: WHAT HAPPENS AFTER --- */}
      <section className="py-24 px-4 sm:px-6 lg:px-8 relative">
        <div className="max-w-7xl mx-auto">
          <div className="mb-16">
            <h2 className="text-4xl md:text-5xl font-bold mb-6">What Happens After You Complete Your Certificate</h2>
            <p className="text-xl text-gray-400 max-w-3xl mb-4">
              You don’t stop here — your career activation begins now.
            </p>
            <p className="text-lg text-gray-300 max-w-3xl border-l-4 border-[#A855F7] pl-4 italic">
              After completing your Google Career Certificate through LeadWise + Coursera, you unlock a career transition system designed to help you move from learning → employment.
            </p>
          </div>

          <h3 className="text-2xl font-bold text-white mb-8 flex items-center gap-3">
            <Briefcase className="text-[#C084FC]" /> Your Career Activation Tools
          </h3>
          <p className="text-gray-400 mb-10 font-medium">These are not optional extras — they are part of your job readiness pathway.</p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {/* Tool 1 */}
            <div className="bg-white/5 border border-white/10 p-8 rounded-3xl flex flex-col hover:border-[#A855F7]/50 transition-colors">
              <h4 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                <span className="text-[#C084FC]">1.</span> Employer Network Access
              </h4>
              <p className="text-sm text-gray-400 mb-6 font-semibold">(CareerCircle Integration)</p>
              <p className="text-gray-300 mb-6 flex-1 text-sm leading-relaxed">
                Get access to a network of 150+ hiring employers actively considering Google Career Certificate graduates. Explore job openings, connect with hiring partners, apply to entry-level roles, and get visibility with employers like Verizon, Deloitte, and Siemens.
              </p>
              <div className="bg-[#A855F7]/10 border border-[#A855F7]/20 p-3 rounded-xl text-xs font-bold text-[#C084FC] mt-auto">
                👉 Your first step into the job market ecosystem.
              </div>
            </div>

            {/* Tool 2 */}
            <div className="bg-white/5 border border-white/10 p-8 rounded-3xl flex flex-col hover:border-[#A855F7]/50 transition-colors">
              <h4 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                <span className="text-[#C084FC]">2.</span> 360° Career Profile
              </h4>
              <p className="text-sm text-gray-400 mb-6 font-semibold">(Stand-Out System)</p>
              <p className="text-gray-300 mb-6 flex-1 text-sm leading-relaxed">
                Build a professional profile that goes beyond a resume. Includes skills gained from your certificate, learning progress data, projects and coursework highlights, and strengths from assessments and experience.
              </p>
              <div className="bg-[#A855F7]/10 border border-[#A855F7]/20 p-3 rounded-xl text-xs font-bold text-[#C084FC] mt-auto">
                👉 Helps employers see you as a whole candidate.
              </div>
            </div>

            {/* Tool 3 */}
            <div className="bg-white/5 border border-white/10 p-8 rounded-3xl flex flex-col hover:border-[#A855F7]/50 transition-colors">
              <h4 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                <span className="text-[#C084FC]">3.</span> Career Readiness Support
              </h4>
              <p className="text-gray-300 mb-6 flex-1 text-sm leading-relaxed mt-2">
                Once you complete your certificate, you gain access to resume building tools, interview preparation guides, career path recommendations, job search strategy support, and virtual hiring events & webinars.
              </p>
              <div className="bg-[#A855F7]/10 border border-[#A855F7]/20 p-3 rounded-xl text-xs font-bold text-[#C084FC] mt-auto">
                👉 This is where learning turns into job strategy.
              </div>
            </div>

            {/* Tool 4 */}
            <div className="bg-white/5 border border-white/10 p-8 rounded-3xl flex flex-col hover:border-[#A855F7]/50 transition-colors">
              <h4 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                <span className="text-[#C084FC]">4.</span> 1:1 Career Coaching
              </h4>
              <p className="text-gray-300 mb-6 flex-1 text-sm leading-relaxed mt-2">
                Get personalized support from career advisors who help you refine your resume, prepare for interviews, understand job requirements, and position yourself for entry-level roles.
              </p>
              <div className="bg-[#A855F7]/10 border border-[#A855F7]/20 p-3 rounded-xl text-xs font-bold text-[#C084FC] mt-auto">
                👉 This is your human support layer after certification.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* --- SECTION 6: OUTCOME STATEMENT (CTA) --- */}
      <section className="py-32 px-4 text-center relative overflow-hidden bg-black/40 border-t border-white/10">
        <div className="absolute inset-0 bg-gradient-to-t from-[#A855F7]/15 to-transparent pointer-events-none"></div>
        <div className="max-w-4xl mx-auto relative z-10">
          
          <div className="mb-12">
            <h2 className="text-3xl md:text-5xl font-extrabold text-white mb-6">LeadWise is not a course platform.</h2>
            <p className="text-xl sm:text-2xl text-[#C084FC] mb-8 font-light leading-relaxed">
              It is a career transformation system combining Coursera learning, AI simulation mentoring, and structured workforce readiness support.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-6 justify-center">
            <a
              href="/forum"
              className="bg-[#A855F7] text-black font-bold px-10 py-5 rounded-xl shadow-[0_0_20px_rgba(168,85,247,0.4)] transition transform hover:-translate-y-1 hover:shadow-[0_0_30px_rgba(168,85,247,0.6)] text-lg flex items-center justify-center gap-3"
            >
              <Cloud size={24} /> Get Certified
            </a>
            <a
              href="https://donation.letsleadwise.org"
              className="bg-white/10 hover:bg-white/20 text-white font-bold px-10 py-5 rounded-xl border border-white/20 hover:border-[#A855F7] transition transform hover:-translate-y-1 text-lg flex items-center justify-center gap-3 backdrop-blur-md"
            >
              <Users size={24} /> Support the Mission
            </a>
          </div>
        </div>
      </section>

      </main>

     {/* --- FOOTER --- */}
      <footer className="bg-[#0c0c0e] text-gray-500 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 flex flex-col items-center gap-8">
          <div className="flex items-center gap-2">
            <img
              src="/logolw.jpg"
              alt="LeadWise Logo"
              className="w-8 h-8 rounded-lg object-cover"
            />
            <span className="font-semibold text-gray-300">
              LeadWise Foundation
            </span>
          </div>
          <div className="text-center">
            <Image
              src="/logolw.jpg"
              alt="LeadWise Foundation Logo"
              width={180}
              height={45}
              className="mx-auto"
            />
          </div>
          <div className="border-t border-white/10 pt-6 text-center text-sm w-full">
            <p className="max-w-3xl mx-auto text-gray-400 mb-4">
              Employer network and career resources are provided through the Google
              Career Certificates program and CareerCircle. Eligibility requirements apply.
            </p>
            <p>&copy; {new Date().getFullYear()} LeadWise Foundation. All rights reserved.</p>
            <p className="max-w-xl mx-auto text-xs text-gray-400 pt-2 italic">
              LeadWise Foundation | A 501(c)(3) nonprofit organization, EIN: 39-3296280.
            </p>
            <p className="text-xs text-gray-500 pt-1">
              Not affiliated with organizations using similar names in legal or consulting sectors.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
