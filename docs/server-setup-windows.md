# MCP Server Setup (Remote) - Windows Server

## Background
Hosting Tally Prime ERP on Windows Server is a popular choice considering the fact Tally software is compatible with Windows-based OS. This documentation helps with setup of setting up Remote MCP server setup for making available Tally as MCP connector for various AI platforms like Claude, ChatGPT, Gemini, Copilot, Grok, Perplexity, Sarvam, etc.

## Pre-requisites
Before proceeding with setup, below are few things an organization needs to have:
* Domain
* SSL Certificate
* Windows Server 2019 (or higher)
* Tally Prime (Silver / Gold)
* Node JS

Note: Kindly avoid using Educational version of Tally Prime ERP, which has limitations of date range. It will result in invalid / partial data being fed to LLM, leading to highly degraded &amp; incorrect responses.

Also, person configuring server must have technical knowledge &amp; experience of below things:
* Hands-on experience of working on Windows Server
* Configuration of web-server IIS (Internet Information Services) for setting up websites

## IIS Configuration
IIS is the standard web-server available in Windows Server which comes pre-installed. Kindly ensure to install **IIS URL Rewrite module** via Microsoft official download page, which enables it to act as reverse proxy. MCP protocol makes it mandtory for Remote MCP server website to be SSL enabled (https), so Server Certificates on IIS must have SSL certificate for it imported into it. Create a website for this domain. In the *Bindings* for website, add **https** binding. Add entry for URL rewrite add a rule with below values in the settings

|Setting|Value|
|--|--|
|Requested URL|Matches the Pattern|
|Using|Regular Expressions|
|Pattern|(.*)|
|Action|Rewrite|
|Rewrite URL|http://localhost:3000/{R:1}|

Start website from IIS

## Tally MCP Server Configuration
Download and extract zip file of Tally MCP Server (link shared in repository home page) into a specific folder on Windows Server. Ensure Node JS is installed (download it from their official page for Windows OS). In the extracted file locate a file named *.env* which acts as configuration for back-end portion of remote MCP server. Edit that configuration file and modify default password to 12+ character long alpha-numeric-symbol based password, and replace https://example.com with your own domain (or sub-domain) which is being setup as website on IIS. Save the *.env* file. Launch PowerShell (Shift + right click &gt; Open PowerShell window here) and run the MCP server back-end using below command

```bat
node dist/server.mjs
```

Ensure this PowerShell window remains open, which keeps remote MCP back-end server alive. Any subsequent reboot of OS kindly launch this powershell window without failing, and ensure to launch Tally and open those companies which needs to be made available for MCP connector.