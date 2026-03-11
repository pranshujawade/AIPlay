---
sidebar_position: 4
title: "Infrastructure Architecture"
---

# Infrastructure Architecture

## Overview

This document defines the comprehensive infrastructure architecture for Sawt AI, an Arabic-first Voice AI platform built on AWS. The architecture is designed to support Series A growth (1,000 concurrent users) with a clear path to 10,000+ concurrent users, leveraging Kubernetes (EKS) for orchestration and GPU instances for AI/ML workloads.

**Key Characteristics:**
- **Cloud Provider:** AWS (primary), with future multi-region expansion
- **Container Orchestration:** Amazon EKS (Kubernetes 1.28+)
- **Infrastructure Management:** Terraform + Terragrunt + ArgoCD (GitOps)
- **Compute:** Mix of CPU (c6i) and GPU (g5/p4d) instances
- **Regions:** Primary: me-south-1 (Bahrain), Future: eu-west-1 (Europe data residency)

---

## 1. AWS Account Strategy

### 1.1 Account Structure

Sawt AI follows AWS's multi-account strategy using AWS Organizations for security isolation, cost allocation, and blast radius containment.

```mermaid
graph TB
    subgraph "AWS Organization - Sawt AI"
        MGMT[Management Account<br/>Root/Master<br/>Billing Consolidation]
        
        subgraph "Organizational Units"
            OU_PROD[Production OU]
            OU_NONPROD[Non-Production OU]
            OU_SECURITY[Security OU]
            OU_INFRA[Infrastructure OU]
        end
        
        MGMT --> OU_PROD
        MGMT --> OU_NONPROD
        MGMT --> OU_SECURITY
        MGMT --> OU_INFRA
        
        OU_PROD --> PROD[Production Account<br/>sawt-ai-prod]
        OU_NONPROD --> DEV[Development Account<br/>sawt-ai-dev]
        OU_NONPROD --> STAGING[Staging Account<br/>sawt-ai-staging]
        OU_SECURITY --> AUDIT[Security/Audit Account<br/>sawt-ai-security]
        OU_SECURITY --> LOG[Log Archive Account<br/>sawt-ai-logs]
        OU_INFRA --> SHARED[Shared Services Account<br/>sawt-ai-shared]
    end
    
    subgraph "Account Purposes"
        PROD_PURPOSE["✓ Live production workloads<br/>✓ Customer data<br/>✓ Strictest security controls"]
        STAGING_PURPOSE["✓ Pre-production testing<br/>✓ Performance testing<br/>✓ Staging data (anonymized)"]
        DEV_PURPOSE["✓ Development environments<br/>✓ Experimentation<br/>✓ Sandbox resources"]
        AUDIT_PURPOSE["✓ Security monitoring<br/>✓ Compliance reporting<br/>✓ Cross-account audit"]
        LOG_PURPOSE["✓ Centralized logging<br/>✓ Log retention<br/>✓ SIEM integration"]
        SHARED_PURPOSE["✓ Shared CI/CD runners<br/>✓ ECR repositories<br/>✓ Route 53 DNS"]
    end
    
    PROD -.-> PROD_PURPOSE
    STAGING -.-> STAGING_PURPOSE
    DEV -.-> DEV_PURPOSE
    AUDIT -.-> AUDIT_PURPOSE
    LOG -.-> LOG_PURPOSE
    SHARED -.-> SHARED_PURPOSE
```

### 1.2 Account Details

| Account | Account ID Pattern | Primary Region | Purpose | Data Classification |
|---------|-------------------|----------------|---------|-------------------|
| sawt-ai-mgmt | 123456789012 | us-east-1 | Organization root, billing | N/A |
| sawt-ai-prod | 123456789013 | me-south-1 | Production workloads | Critical |
| sawt-ai-staging | 123456789014 | me-south-1 | Staging/QA | Internal |
| sawt-ai-dev | 123456789015 | me-south-1 | Development | Internal |
| sawt-ai-security | 123456789016 | me-south-1 | Security tooling | Critical |
| sawt-ai-logs | 123456789017 | me-south-1 | Log aggregation | Internal |
| sawt-ai-shared | 123456789018 | me-south-1 | Shared services | Internal |

### 1.3 IAM Strategy

#### Cross-Account Access Pattern

```mermaid
graph LR
    subgraph "IAM Identity Center / SSO"
        SSO[AWS IAM Identity Center<br/>Central Identity Source]
        
        subgraph "Permission Sets"
            PS_ADMIN[AdministratorAccess<br/>- Platform Team<br/>- DevOps Team]
            PS_DEV[PowerUserAccess<br/>- Engineering Leads]
            PS_READONLY[ViewOnlyAccess<br/>- QA Team<br/>- Support]
            PS_DB[DatabaseAccess<br/>- DBAs<br/>- Limited production]
        end
        
        SSO --> PS_ADMIN
        SSO --> PS_DEV
        SSO --> PS_READONLY
        SSO --> PS_DB
    end
    
    subgraph "Account Access"
        PROD[Production Account]
        STAGING[Staging Account]
        DEV[Development Account]
    end
    
    PS_ADMIN -.->|Full Access| PROD
    PS_ADMIN -.->|Full Access| STAGING
    PS_ADMIN -.->|Full Access| DEV
    
    PS_DEV -.->|Read Only| PROD
    PS_DEV -.->|Full Access| STAGING
    PS_DEV -.->|Full Access| DEV
    
    PS_READONLY -.->|Read Only| PROD
    PS_READONLY -.->|Read Only| STAGING
    
    PS_DB -.->|Limited DB Access| PROD
    PS_DB -.->|Full DB Access| STAGING
```

#### Service Roles Architecture

```mermaid
graph TB
    subgraph "IAM Roles for Service Accounts IRSA"
        OIDC[EKS OIDC Provider]
        
        subgraph "Service Account Roles"
            SA_INGRESS[alb-ingress-controller-role<br/>ALB Ingress Controller]
            SA_EXTERNAL_DNS[external-dns-role<br/>External DNS]
            SA_CLUSTER_AUTOSCALER[cluster-autoscaler-role<br/>Cluster Autoscaler]
            SA_KARPENTER[karpenter-role<br/>Karpenter Node Provisioner]
            SA_CSI_DRIVER[ebs-csi-driver-role<br/>EBS CSI Driver]
            SA_APP_SERVICES[app-services-role<br/>Application Services<br/>S3, SQS, DynamoDB access]
        end
        
        OIDC --> SA_INGRESS
        OIDC --> SA_EXTERNAL_DNS
        OIDC --> SA_CLUSTER_AUTOSCALER
        OIDC --> SA_KARPENTER
        OIDC --> SA_CSI_DRIVER
        OIDC --> SA_APP_SERVICES
    end
    
    subgraph "AWS Services"
        ALB[Application Load Balancer]
        R53[Route 53]
        EC2[EC2 Auto Scaling]
        EBS[EBS Volumes]
        S3[S3 Buckets]
        SQS[SQS Queues]
        DDB[DynamoDB]
    end
    
    SA_INGRESS --> ALB
    SA_EXTERNAL_DNS --> R53
    SA_CLUSTER_AUTOSCALER --> EC2
    SA_KARPENTER --> EC2
    SA_CSI_DRIVER --> EBS
    SA_APP_SERVICES --> S3
    SA_APP_SERVICES --> SQS
    SA_APP_SERVICES --> DDB
```

### 1.4 Service Control Policies (SCPs)

| SCP Name | Scope | Description |
|----------|-------|-------------|
| DenyRootAccountUsage | All accounts | Prevent root account usage except for emergency break-glass |
| RequireMFAForDestructiveActions | All accounts | Require MFA for delete operations, IAM changes |
| RestrictRegions | Non-prod accounts | Limit to me-south-1, us-east-1 only |
| DenyExpensiveInstances | Dev account | Block p4d, p5 instances in dev |
| RequireEncryption | All accounts | Enforce encryption at rest for all storage |
| DenyPublicS3Buckets | Production | Prevent public S3 bucket policies |
| RequireVPCEndpoints | Production | Force VPC endpoints for AWS services |

**Example SCP: DenyRootAccountUsage**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyRootAccountUsage",
      "Effect": "Deny",
      "Action": "*",
      "Resource": "*",
      "Condition": {
        "StringLike": {
          "aws:PrincipalArn": "arn:aws:iam::*:root"
        }
      }
    }
  ]
}
```

---

## 2. Network Architecture

### 2.1 VPC Design Overview

```mermaid
graph TB
    subgraph "AWS Region: me-south-1"
        subgraph "VPC: sawt-ai-prod-vpc<br/>CIDR: 10.0.0.0/16<br/>~65,536 IPs"
            
            subgraph "Availability Zone A<br/>me-south-1a"
                PUB_A[Public Subnet A<br/>10.0.0.0/22<br/>ALB, NAT GW]
                APP_A[Private App Subnet A<br/>10.0.16.0/20<br/>EKS Pods]
                DATA_A[Private Data Subnet A<br/>10.0.128.0/21<br/>RDS, ElastiCache]
                GPU_A[Private GPU Subnet A<br/>10.0.192.0/21<br/>GPU Nodes]
            end
            
            subgraph "Availability Zone B<br/>me-south-1b"
                PUB_B[Public Subnet B<br/>10.0.4.0/22<br/>ALB, NAT GW]
                APP_B[Private App Subnet B<br/>10.0.32.0/20<br/>EKS Pods]
                DATA_B[Private Data Subnet B<br/>10.0.136.0/21<br/>RDS, ElastiCache]
                GPU_B[Private GPU Subnet B<br/>10.0.200.0/21<br/>GPU Nodes]
            end
            
            subgraph "Availability Zone C<br/>me-south-1c"
                PUB_C[Public Subnet C<br/>10.0.8.0/22<br/>ALB, NAT GW]
                APP_C[Private App Subnet C<br/>10.0.48.0/20<br/>EKS Pods]
                DATA_C[Private Data Subnet C<br/>10.0.144.0/21<br/>RDS, ElastiCache]
                GPU_C[Private GPU Subnet C<br/>10.0.208.0/21<br/>GPU Nodes]
            end
            
        end
        
        IGW[Internet Gateway]
        NAT_A[NAT Gateway A<br/>EIP]
        NAT_B[NAT Gateway B<br/>EIP]
        NAT_C[NAT Gateway C<br/>EIP]
    end
    
    INTERNET((Internet))
    
    INTERNET <--> IGW
    IGW <--> PUB_A
    IGW <--> PUB_B
    IGW <--> PUB_C
    
    PUB_A --> NAT_A
    PUB_B --> NAT_B
    PUB_C --> NAT_C
    
    NAT_A --> APP_A
    NAT_A --> DATA_A
    NAT_A --> GPU_A
    
    NAT_B --> APP_B
    NAT_B --> DATA_B
    NAT_B --> GPU_B
    
    NAT_C --> APP_C
    NAT_C --> DATA_C
    NAT_C --> GPU_C
```

### 2.2 CIDR Planning

| Subnet Type | AZ A | AZ B | AZ C | Total IPs | Purpose |
|-------------|------|------|------|-----------|---------|
| Public | 10.0.0.0/22 | 10.0.4.0/22 | 10.0.8.0/22 | ~4,000 | ALB, NAT GW, Bastion |
| Private App | 10.0.16.0/20 | 10.0.32.0/20 | 10.0.48.0/20 | ~12,000 | EKS pods, services |
| Private Data | 10.0.128.0/21 | 10.0.136.0/21 | 10.0.144.0/21 | ~6,000 | RDS, ElastiCache, OpenSearch |
| Private GPU | 10.0.192.0/21 | 10.0.200.0/21 | 10.0.208.0/21 | ~6,000 | GPU inference nodes |
| Reserved | 10.0.64.0/19 | - | - | ~8,000 | Future expansion |
| Reserved | 10.0.160.0/20 | - | - | ~4,000 | Future expansion |
| Reserved | 10.0.216.0/21 | - | - | ~2,000 | Future expansion |

**Future Multi-Region CIDR Plan:**

| Region | VPC CIDR | Purpose |
|--------|----------|---------|
| me-south-1 (Bahrain) | 10.0.0.0/16 | Primary production |
| eu-west-1 (Ireland) | 10.1.0.0/16 | European data residency |
| us-east-1 (Virginia) | 10.2.0.0/16 | DR / Global services |

### 2.3 VPC Endpoints Strategy

To reduce NAT Gateway costs and improve security, VPC endpoints are deployed for all AWS services:

```mermaid
graph TB
    subgraph "VPC: sawt-ai-prod-vpc"
        subgraph "Gateway Endpoints<br/>Free, Route Table Based"
            S3_GW[S3 Gateway Endpoint]
            DDB_GW[DynamoDB Gateway Endpoint]
        end
        
        subgraph "Interface Endpoints<br/>ENI-based, PrivateLink"
            ECR_API[ECR API Endpoint<br/>com.amazonaws.me-south-1.ecr.api]
            ECR_DKR[ECR DKR Endpoint<br/>com.amazonaws.me-south-1.ecr.dkr]
            SQS_EP[SQS Endpoint]
            SNS_EP[SNS Endpoint]
            SM_EP[Secrets Manager Endpoint]
            CW_EP[CloudWatch Endpoint]
            XRAY_EP[X-Ray Endpoint]
        end
        
        subgraph "Private Subnets"
            APP_SUBNET[Private App Subnets]
            DATA_SUBNET[Private Data Subnets]
            GPU_SUBNET[Private GPU Subnets]
        end
    end
    
    APP_SUBNET --> S3_GW
    APP_SUBNET --> DDB_GW
    APP_SUBNET --> ECR_API
    APP_SUBNET --> ECR_DKR
    APP_SUBNET --> SQS_EP
    APP_SUBNET --> SNS_EP
    APP_SUBNET --> SM_EP
    
    DATA_SUBNET --> S3_GW
    DATA_SUBNET --> DDB_GW
    
    GPU_SUBNET --> S3_GW
    GPU_SUBNET --> ECR_API
    GPU_SUBNET --> ECR_DKR
```

**Cost Impact:**
- Without VPC endpoints: ~$0.045/GB data transfer through NAT Gateway
- With VPC endpoints: Gateway endpoints free, Interface endpoints ~$7.20/month per AZ per service
- Estimated monthly savings: $500-1000 for typical workload

### 2.4 Transit Gateway (Future)

```mermaid
graph TB
    subgraph "Future: Multi-Region with Transit Gateway"
        TGW[Transit Gateway<br/>sawt-ai-tgw]
        
        subgraph "me-south-1 (Primary)"
            VPC_PROD[Production VPC<br/>10.0.0.0/16]
            VPC_SHARED[Shared Services VPC<br/>10.10.0.0/16]
        end
        
        subgraph "eu-west-1 (Europe)"
            VPC_EU[EU Production VPC<br/>10.1.0.0/16]
            TGW_EU[Transit Gateway<br/>eu-west-1]
        end
        
        subgraph "us-east-1 (DR)"
            VPC_DR[DR VPC<br/>10.2.0.0/16]
            TGW_US[Transit Gateway<br/>us-east-1]
        end
        
        TGW <-->|Peering| TGW_EU
        TGW <-->|Peering| TGW_US
        
        VPC_PROD --> TGW
        VPC_SHARED --> TGW
        VPC_EU --> TGW_EU
        VPC_DR --> TGW_US
    end
```

### 2.5 DNS and CloudFront Architecture

```mermaid
graph TB
    subgraph "DNS & CDN Architecture"
        R53[Route 53<br/>sawt.ai Hosted Zone]
        
        subgraph "CloudFront Distribution"
            CF[CloudFront<br/>Global Edge Network]
            
            subgraph "Origins"
                ORIGIN_API[API Origin<br/>ALB - me-south-1]
                ORIGIN_S3[S3 Origin<br/>Static Assets<br/>OAC Protected]
                ORIGIN_MEDIA[Media Origin<br/>S3 Audio Files<br/>Signed URLs]
            end
        end
        
        subgraph "Certificate Manager"
            ACM_US[ACM Certificate<br/>us-east-1<br/>CloudFront]
            ACM_ME[ACM Certificate<br/>me-south-1<br/>ALB]
        end
    end
    
    USERS((Users))
    
    USERS -->|api.sawt.ai| R53
    USERS -->|app.sawt.ai| R53
    USERS -->|media.sawt.ai| R53
    
    R53 -->|A/AAAA Alias| CF
    
    CF -->|/api/*| ORIGIN_API
    CF -->|/static/*| ORIGIN_S3
    CF -->|/media/*| ORIGIN_MEDIA
    
    ORIGIN_API -->|HTTPS| ALB[ALB me-south-1]
    
    ACM_US -.->|TLS| CF
    ACM_ME -.->|TLS| ALB
```

**Route 53 Records:**

| Record | Type | Target | Purpose |
|--------|------|--------|---------|
| sawt.ai | A | CloudFront | Main application |
| api.sawt.ai | A | CloudFront | API endpoint |
| media.sawt.ai | A | CloudFront | Audio streaming |
| ws.sawt.ai | A | ALB | WebSocket direct |
| status.sawt.ai | CNAME | statuspage.io | Status page |

---

## 3. EKS Cluster Architecture

### 3.1 Cluster Configuration

```mermaid
graph TB
    subgraph "EKS Cluster: sawt-ai-prod"
        CP[EKS Control Plane<br/>Managed by AWS<br/>Kubernetes 1.28+]
        
        subgraph "OIDC Provider"
            OIDC[OIDC Identity Provider<br/>IRSA enabled]
        end
        
        subgraph "Add-ons"
            VPC_CNI[VPC CNI<br/>Custom networking]
            COREDNS[CoreDNS<br/>Autoscaling]
            KUBE_PROXY[kube-proxy<br/>IPVS mode]
            EBS_CSI[EBS CSI Driver<br/>GP3 volumes]
            SNAPSHOT[Snapshot Controller]
        end
        
        subgraph "Namespace Architecture"
            NS_CP[control-plane<br/>Auth, Billing, Workspace]
            NS_AUDIO[audio-services<br/>TTS, STT, Dubbing]
            NS_AGENTS[agents<br/>Agent Runtime, Orchestrator]
            NS_INFRA[infrastructure<br/>Ingress, DNS, Autoscaler]
            NS_MONITORING[monitoring<br/>Prometheus, Grafana]
            NS_GPU[gpu-workloads<br/>Inference, Training]
        end
        
        CP --> OIDC
        CP --> VPC_CNI
        CP --> COREDNS
        CP --> KUBE_PROXY
        CP --> EBS_CSI
        CP --> SNAPSHOT
        
        CP --> NS_CP
        CP --> NS_AUDIO
        CP --> NS_AGENTS
        CP --> NS_INFRA
        CP --> NS_MONITORING
        CP --> NS_GPU
    end
```

### 3.2 Node Group Architecture

```mermaid
graph TB
    subgraph "EKS Node Groups"
        
        subgraph "control-plane-nodes<br/>c6i.xlarge | 4 vCPU | 8 GB"
            CP_NODES["Nodes: 3-6<br/>Purpose: Auth, Billing, Workspace<br/>Taints: None<br/>Labels: workload=control-plane"]
        end
        
        subgraph "audio-service-nodes<br/>c6i.2xlarge | 8 vCPU | 16 GB"
            AUDIO_NODES["Nodes: 3-10<br/>Purpose: TTS, STT, Dubbing<br/>Taints: None<br/>Labels: workload=audio"]
        end
        
        subgraph "agent-nodes<br/>c6i.xlarge | 4 vCPU | 8 GB"
            AGENT_NODES["Nodes: 2-6<br/>Purpose: Agent Runtime, Orchestrator<br/>Taints: None<br/>Labels: workload=agents"]
        end
        
        subgraph "gpu-inference-nodes<br/>g5.xlarge/g5.2xlarge | NVIDIA A10G"
            GPU_NODES["Nodes: 2-8<br/>Purpose: Model Inference<br/>Taints: nvidia.com/gpu=true:NoSchedule<br/>Labels: nvidia.com/gpu.present=true"]
        end
        
        subgraph "gpu-training-nodes<br/>p4d.24xlarge | NVIDIA A100 x8"
            TRAIN_NODES["Nodes: 0-2<br/>Purpose: Voice Cloning Training<br/>Taints: nvidia.com/gpu.training=true:NoSchedule<br/>Labels: nvidia.com/gpu.training=true<br/>Scale-to-zero: Enabled"]
        end
        
    end
    
    subgraph "Auto-scaling"
        CA[Cluster Autoscaler<br/>CPU Nodes]
        KARPENTER[Karpenter<br/>GPU Nodes]
        KEDA[KEDA<br/>Event-driven scaling]
    end
    
    CA --> CP_NODES
    CA --> AUDIO_NODES
    CA --> AGENT_NODES
    KARPENTER --> GPU_NODES
    KARPENTER --> TRAIN_NODES
    KEDA --> AUDIO_NODES
    KEDA --> GPU_NODES
```

### 3.3 Node Group Specifications

| Node Group | Instance Type | vCPU | Memory | GPU | Min | Desired | Max | Cost/Month* |
|------------|---------------|------|--------|-----|-----|---------|-----|-------------|
| control-plane-nodes | c6i.xlarge | 4 | 8 GB | - | 3 | 3 | 6 | ~$420 |
| audio-service-nodes | c6i.2xlarge | 8 | 16 GB | - | 3 | 4 | 10 | ~$1,120 |
| agent-nodes | c6i.xlarge | 4 | 8 GB | - | 2 | 3 | 6 | ~$420 |
| gpu-inference-nodes | g5.xlarge | 4 | 16 GB | A10G (24GB) | 2 | 2 | 8 | ~$2,400 |
| gpu-training-nodes | p4d.24xlarge | 96 | 1152 GB | A100x8 (320GB) | 0 | 0 | 2 | ~$32,000** |

*me-south-1 on-demand pricing, **only when running

### 3.4 GPU Operator Architecture

```mermaid
graph TB
    subgraph "NVIDIA GPU Operator Stack"
        
        subgraph "GPU Operator"
            GPU_OP[GPU Operator<br/>Helm Chart]
            
            subgraph "Components"
                DEVICE_PLUGIN[Device Plugin<br/>GPU resource exposure]
                DCGM[DCGM Exporter<br/>GPU metrics]
                DRIVER[Driver Installer<br/>NVIDIA drivers]
                CONTAINER_TOOLKIT[Container Toolkit<br/>Docker runtime]
                GFD[GPU Feature Discovery<br/>Node labels]
            end
        end
        
        subgraph "GPU Nodes"
            GPU_NODE1[GPU Node 1<br/>g5.xlarge]
            GPU_NODE2[GPU Node 2<br/>g5.2xlarge]
        end
        
        subgraph "Workloads"
            TTS_POD[TTS Pod<br/>requests: nvidia.com/gpu: 1]
            STT_POD[STT Pod<br/>requests: nvidia.com/gpu: 1]
            VC_POD[Voice Clone Pod<br/>requests: nvidia.com/gpu: 1]
        end
        
        GPU_OP --> DEVICE_PLUGIN
        GPU_OP --> DCGM
        GPU_OP --> DRIVER
        GPU_OP --> CONTAINER_TOOLKIT
        GPU_OP --> GFD
        
        DEVICE_PLUGIN --> GPU_NODE1
        DEVICE_PLUGIN --> GPU_NODE2
        DCGM --> GPU_NODE1
        DCGM --> GPU_NODE2
        DRIVER --> GPU_NODE1
        DRIVER --> GPU_NODE2
        
        GPU_NODE1 --> TTS_POD
        GPU_NODE2 --> STT_POD
        GPU_NODE2 --> VC_POD
    end
```

### 3.5 Namespace Strategy

| Namespace | Purpose | Resource Quota | Network Policy |
|-----------|---------|----------------|----------------|
| control-plane | Auth, Billing, Workspace services | CPU: 20, Mem: 40Gi | Deny ingress from other namespaces except ingress-nginx |
| audio-services | TTS, STT, Dubbing services | CPU: 40, Mem: 80Gi | Allow from control-plane, agents; deny from external |
| agents | Agent runtime, meeting orchestrator | CPU: 20, Mem: 40Gi | Allow from control-plane; restricted egress |
| gpu-workloads | Inference pods, training jobs | GPU: 8 | Isolated, only allow from audio-services |
| infrastructure | Ingress, DNS, cert-manager, autoscaler | CPU: 10, Mem: 20Gi | Full access required |
| monitoring | Prometheus, Grafana, Loki | CPU: 20, Mem: 60Gi | Read metrics from all namespaces |
| kube-system | EKS managed components | No limit | Full access |

---

## 4. Load Balancing Architecture

### 4.1 ALB and NLB Configuration

```mermaid
graph TB
    subgraph "Load Balancing Layer"
        
        subgraph "Application Load Balancer<br/>ALB - api.sawt.ai"
            ALB[ALB<br/>Cross-AZ Enabled<br/>Deletion Protection]
            
            subgraph "Listeners"
                L80[Listener:80<br/>Redirect to 443]
                L443[Listener:443<br/>HTTPS + ACM Cert]
                L443_WS[Listener:443<br/>WebSocket Upgrade]
            end
            
            subgraph "Target Groups"
                TG_REST[/api/*<br/>REST API TG<br/>Health: /health<br/>Stickiness: 0s]
                TG_WS[/ws/*<br/>WebSocket TG<br/>Health: /health<br/>Stickiness: 3600s]
                TG_GRPC[/grpc/*<br/>gRPC TG<br/>Health: /grpc.health.v1/Check]
            end
        end
        
        subgraph "Network Load Balancer<br/>NLB - grpc.sawt.ai"
            NLB[NLB<br/>Cross-AZ Enabled<br/>Static IPs]
            
            subgraph "NLB Listeners"
                NL443[Listener:443<br/>TCP + TLS]
                NL50051[Listener:50051<br/>gRPC Native]
            end
            
            subgraph "NLB Target Groups"
                TG_NLB_GRPC[gRPC Services TG<br/>Protocol: TCP<br/>Health: TCP check]
            end
        end
        
        ALB --> L80
        ALB --> L443
        ALB --> L443_WS
        
        L443 --> TG_REST
        L443_WS --> TG_WS
        L443 --> TG_GRPC
        
        NLB --> NL443
        NLB --> NL50051
        NL443 --> TG_NLB_GRPC
        NL50051 --> TG_NLB_GRPC
    end
    
    subgraph "EKS Services"
        SVC_REST[REST API Service<br/>Type: NodePort]
        SVC_WS[WebSocket Service<br/>Type: NodePort<br/>Session Affinity]
        SVC_GRPC[gRPC Service<br/>Type: NodePort]
    end
    
    TG_REST --> SVC_REST
    TG_WS --> SVC_WS
    TG_GRPC --> SVC_GRPC
    TG_NLB_GRPC --> SVC_GRPC
```

### 4.2 Target Group Configuration

| Target Group | Protocol | Health Check | Deregistration Delay | Stickiness | Use Case |
|--------------|----------|--------------|---------------------|------------|----------|
| api-rest-tg | HTTP | /health, 200, 5s interval | 30s | Disabled | REST API calls |
| api-ws-tg | HTTP | /health, 200, 10s interval | 60s | 1 hour | WebSocket connections |
| api-grpc-tg | HTTPS | /grpc.health.v1/Check | 30s | Disabled | gRPC over ALB |
| nlb-grpc-tg | TCP | TCP check, 10s interval | 30s | N/A | Low-latency gRPC |

### 4.3 SSL/TLS Configuration

```mermaid
graph TB
    subgraph "TLS Termination Flow"
        USER[User Browser/App]
        
        subgraph "Edge - CloudFront"
            CF[CloudFront<br/>TLS 1.3]
            ACM_US[ACM Certificate<br/>*.sawt.ai<br/>us-east-1]
        end
        
        subgraph "Origin - ALB"
            ALB[ALB<br/>TLS 1.2]
            ACM_ME[ACM Certificate<br/>*.sawt.ai<br/>me-south-1]
        end
        
        subgraph "Internal - Pod"
            POD[Application Pod<br/>HTTP only]
        end
        
        USER <-->|HTTPS TLS 1.3| CF
        CF <-->|HTTPS TLS 1.2| ALB
        ALB -->|HTTP| POD
        
        ACM_US -.-> CF
        ACM_ME -.-> ALB
    end
```

**Certificate Strategy:**
- Primary: `*.sawt.ai` wildcard certificate
- Secondary: `sawt.ai` apex domain certificate
- Auto-renewal: ACM managed
- Backup: Let's Encrypt via cert-manager for internal services

---

## 5. Database Infrastructure

### 5.1 Aurora PostgreSQL Architecture

```mermaid
graph TB
    subgraph "Aurora PostgreSQL Cluster"
        
        subgraph "Aurora Global Database<br/>Future: Multi-Region"
            PRIMARY[Aurora Primary<br/>db.r6g.xlarge<br/>me-south-1a]
            REPLICA1[Aurora Replica 1<br/>db.r6g.large<br/>me-south-1b]
            REPLICA2[Aurora Replica 2<br/>db.r6g.large<br/>me-south-1c]
        end
        
        subgraph "Connection Management"
            PG_BOUNCER[PgBouncer<br/>Connection Pooling<br/>Max: 1000 conns]
            RDS_PROXY[RDS Proxy<br/>IAM Auth<br/>Auto-scaling]
        end
        
        subgraph "Storage"
            AURORA_STORAGE[Aurora Storage<br/>Auto-scaling<br/>6-way replication]
        end
        
        subgraph "Backup"
            SNAPSHOT[Automated Snapshots<br/>35-day retention]
            BACKTRACK[Backtrack<br/>72-hour window]
        end
        
        PRIMARY --> AURORA_STORAGE
        REPLICA1 --> AURORA_STORAGE
        REPLICA2 --> AURORA_STORAGE
        
        PRIMARY -.->|Replication| REPLICA1
        PRIMARY -.->|Replication| REPLICA2
        
        PG_BOUNCER --> PRIMARY
        RDS_PROXY --> PRIMARY
    end
    
    subgraph "Applications"
        APP1[Application Pods<br/>via PgBouncer]
        APP2[Lambda Functions<br/>via RDS Proxy]
    end
    
    APP1 --> PG_BOUNCER
    APP2 --> RDS_PROXY
```

### 5.2 Aurora Configuration

| Component | Configuration | Notes |
|-----------|--------------|-------|
| Engine | Aurora PostgreSQL 15.4 | Latest stable |
| Primary Instance | db.r6g.xlarge | 4 vCPU, 32 GB RAM |
| Replica Instances | db.r6g.large x 2 | 2 vCPU, 16 GB RAM each |
| Storage | Auto-scaling | Starts at 100 GB, max 64 TB |
| Backup Retention | 35 days | Automated snapshots |
| Backtrack | 72 hours | Point-in-time recovery |
| Multi-AZ | Yes | 3 AZs for HA |
| Encryption | AES-256 | AWS KMS managed |

### 5.3 DynamoDB Architecture

```mermaid
graph TB
    subgraph "DynamoDB Tables"
        
        subgraph "Core Tables"
            T_SESSIONS[Sessions<br/>PK: userId, SK: sessionId<br/>TTL: 24h]
            T_WS_CONNECTIONS[WebSocketConnections<br/>PK: connectionId<br/>GSI: userId]
            T_RATE_LIMITS[RateLimits<br/>PK: key, SK: window<br/>TTL: 1h]
        end
        
        subgraph "Audio Tables"
            T_AUDIO_METADATA[AudioMetadata<br/>PK: audioId<br/>GSI: userId, createdAt]
            T_PROCESSING_QUEUE[ProcessingQueue<br/>PK: jobId<br/>Status GSI]
        end
        
        subgraph "Caching"
            DAX[DAX Cluster<br/>r5.large x 3<br/>Microsecond latency]
        end
        
        subgraph "Capacity Mode"
            ON_DEMAND[On-Demand<br/>Pay per request<br/>Auto-scaling]
        end
        
        T_SESSIONS --> ON_DEMAND
        T_WS_CONNECTIONS --> ON_DEMAND
        T_RATE_LIMITS --> ON_DEMAND
        T_AUDIO_METADATA --> ON_DEMAND
        T_PROCESSING_QUEUE --> ON_DEMAND
        
        T_SESSIONS -.->|Hot data| DAX
        T_AUDIO_METADATA -.->|Hot data| DAX
    end
```

### 5.4 DynamoDB Table Design

| Table | Partition Key | Sort Key | GSIs | Capacity | TTL |
|-------|--------------|----------|------|----------|-----|
| Sessions | userId | sessionId | None | On-Demand | 24 hours |
| WebSocketConnections | connectionId | - | userId-index | On-Demand | 1 hour |
| RateLimits | limitKey | windowStart | None | On-Demand | 1 hour |
| AudioMetadata | audioId | createdAt | userId-index | On-Demand | None |
| ProcessingJobs | jobId | createdAt | status-index | On-Demand | 7 days |
| VoiceModels | modelId | version | userId-index | On-Demand | None |

### 5.5 ElastiCache Redis Architecture

```mermaid
graph TB
    subgraph "ElastiCache Redis Cluster"
        
        subgraph "Redis Cluster Mode Enabled"
            SHARD1[Shard 1<br/>Primary + Replica]
            SHARD2[Shard 2<br/>Primary + Replica]
            SHARD3[Shard 3<br/>Primary + Replica]
        end
        
        subgraph "Node Configuration"
            NODE_TYPE[cache.r6g.large<br/>13 GB memory per node]
        end
        
        subgraph "Use Cases"
            CACHE_SESSIONS[Session Cache<br/>TTL: 1h]
            CACHE_RATE_LIMIT[Rate Limiting<br/>Sliding window]
            CACHE_AUDIO_META[Audio Metadata<br/>TTL: 5m]
            CACHE_MODEL_PRED[Model Predictions<br/>TTL: 1h]
            PUB_SUB[Pub/Sub<br/>Real-time events]
        end
        
        SHARD1 --> NODE_TYPE
        SHARD2 --> NODE_TYPE
        SHARD3 --> NODE_TYPE
        
        CACHE_SESSIONS --> SHARD1
        CACHE_RATE_LIMIT --> SHARD2
        CACHE_AUDIO_META --> SHARD3
        CACHE_MODEL_PRED --> SHARD1
        PUB_SUB --> SHARD2
    end
```

### 5.6 OpenSearch Architecture

```mermaid
graph TB
    subgraph "OpenSearch Domain"
        
        subgraph "Cluster Configuration"
            MASTER[Master Nodes<br/>t3.medium.search x 3<br/>Dedicated masters]
            DATA_HOT[Hot Data Nodes<br/>r6g.large.search x 2<br/>Active indices]
            DATA_WARM[Warm Data Nodes<br/>ultrawarm1.medium.search x 1<br/>Older indices]
        end
        
        subgraph "Index Lifecycle"
            IDX_LOGS[logs-YYYY.MM.DD<br/>Hot: 7 days]
            IDX_METRICS[metrics-YYYY.MM.DD<br/>Hot: 7 days]
            IDX_AUDIT[audit-YYYY.MM<br/>Warm: 90 days]
        end
        
        subgraph "ILM Policy"
            POLICY[Hot → Warm → Delete<br/>7d → 90d → 365d]
        end
        
        MASTER --> DATA_HOT
        MASTER --> DATA_WARM
        
        DATA_HOT --> IDX_LOGS
        DATA_HOT --> IDX_METRICS
        DATA_WARM --> IDX_AUDIT
        
        POLICY -.-> IDX_LOGS
        POLICY -.-> IDX_METRICS
        POLICY -.-> IDX_AUDIT
    end
```

---

## 6. Storage Architecture

### 6.1 S3 Bucket Strategy

```mermaid
graph TB
    subgraph "S3 Storage Architecture"
        
        subgraph "Application Buckets"
            B_AUDIO_GEN[audio-generated<br/>TTS output, processed audio]
            B_VOICE_SAMPLES[voice-samples<br/>Voice cloning inputs]
            B_MODEL_ARTIFACTS[model-artifacts<br/>Trained models, checkpoints]
            B_DOCUMENTS[documents<br/>User uploads, exports]
        end
        
        subgraph "Infrastructure Buckets"
            B_BACKUPS[backups<br/>Database backups, snapshots]
            B_LOGS[logs<br/>ALB logs, CloudTrail]
            B_TERRAFORM[terraform-state<br/>IaC state files]
        end
        
        subgraph "Access Patterns"
            CF[CloudFront<br/>OAC Protected]
            PRESIGNED[Pre-signed URLs<br/>15-min expiry]
            VPC_EP[VPC Endpoint<br/>Private access]
        end
        
        subgraph "Lifecycle Policies"
            LIFECYCLE[Hot → IA → Glacier<br/>30d → 90d → 1y]
        end
        
        B_AUDIO_GEN --> CF
        B_AUDIO_GEN --> PRESIGNED
        B_AUDIO_GEN --> LIFECYCLE
        
        B_VOICE_SAMPLES --> PRESIGNED
        B_VOICE_SAMPLES --> LIFECYCLE
        
        B_MODEL_ARTIFACTS --> VPC_EP
        B_MODEL_ARTIFACTS --> LIFECYCLE
        
        B_DOCUMENTS --> CF
        B_DOCUMENTS --> LIFECYCLE
        
        B_BACKUPS --> VPC_EP
        B_BACKUPS --> LIFECYCLE
        
        B_LOGS --> LIFECYCLE
    end
```

### 6.2 S3 Bucket Configuration

| Bucket | Purpose | Encryption | Versioning | Replication | Lifecycle |
|--------|---------|------------|------------|-------------|-----------|
| sawt-ai-audio-generated | TTS output, processed audio | SSE-KMS | Enabled | CRR to eu-west-1 | 30d→IA, 90d→Glacier |
| sawt-ai-voice-samples | Voice cloning inputs | SSE-KMS | Enabled | CRR to eu-west-1 | 30d→IA, 1y→Delete |
| sawt-ai-model-artifacts | Trained models | SSE-KMS | Enabled | None | 7d→IA |
| sawt-ai-documents | User uploads | SSE-S3 | Enabled | CRR to eu-west-1 | 90d→IA |
| sawt-ai-backups | Database backups | SSE-KMS | Disabled | None | 30d→Glacier |
| sawt-ai-logs | Access logs | SSE-S3 | Disabled | None | 90d→Delete |
| sawt-ai-terraform-state | IaC state | SSE-KMS | Enabled | None | None |

### 6.3 CloudFront and S3 Integration

```mermaid
graph TB
    subgraph "CloudFront Distribution: media.sawt.ai"
        
        CF[CloudFront Distribution]
        
        subgraph "Origins"
            O_AUDIO[Audio Origin<br/>S3: audio-generated<br/>OAC Protected]
            O_STATIC[Static Origin<br/>S3: static-assets<br/>OAC Protected]
            O_API[API Origin<br/>ALB<br/>Custom headers]
        end
        
        subgraph "Cache Behaviors"
            B_AUDIO_BEHAVIOR[/audio/*<br/>TTL: 1 year<br/>Signed URLs]
            B_STATIC_BEHAVIOR[/static/*<br/>TTL: 1 year<br/>Query string whitelist]
            B_API_BEHAVIOR[/api/*<br/>TTL: 0<br/>Forward all]
        end
        
        subgraph "Security"
            OAC[Origin Access Control<br/>S3 authentication]
            WAF[AWS WAF<br/>Rate limiting<br/>Bot protection]
            SHIELD[Shield Standard<br/>DDoS protection]
        end
        
        CF --> B_AUDIO_BEHAVIOR
        CF --> B_STATIC_BEHAVIOR
        CF --> B_API_BEHAVIOR
        
        B_AUDIO_BEHAVIOR --> O_AUDIO
        B_STATIC_BEHAVIOR --> O_STATIC
        B_API_BEHAVIOR --> O_API
        
        OAC -.-> O_AUDIO
        OAC -.-> O_STATIC
        
        WAF -.-> CF
        SHIELD -.-> CF
    end
    
    USER[User/App] --> CF
```

### 6.4 Pre-signed URL Pattern

```mermaid
sequenceDiagram
    participant U as User
    participant API as API Service
    participant S3 as S3
    participant CF as CloudFront
    
    U->>API: Request audio file (audioId)
    API->>API: Validate user permissions
    API->>S3: Generate pre-signed URL
    S3-->>API: Signed URL (15-min expiry)
    API-->>U: Return signed CloudFront URL
    
    U->>CF: GET /audio/{audioId}?signature=...
    CF->>CF: Validate signature
    CF->>S3: Fetch object (if not cached)
    S3-->>CF: Audio data
    CF-->>U: Stream audio
```

---

## 7. GPU Serving Infrastructure

### 7.1 GPU Instance Selection Rationale

| Instance Type | GPU | GPU Memory | vCPU | Memory | Use Case | Cost/hr* |
|--------------|-----|------------|------|--------|----------|----------|
| g5.xlarge | A10G | 24 GB | 4 | 16 GB | Light inference, dev | $1.006 |
| g5.2xlarge | A10G | 24 GB | 8 | 32 GB | Standard inference | $1.212 |
| g5.4xlarge | A10G | 24 GB | 16 | 64 GB | Heavy inference | $1.624 |
| g5.12xlarge | A10G x4 | 96 GB | 48 | 192 GB | Multi-model serving | $5.672 |
| p4d.24xlarge | A100 x8 | 320 GB | 96 | 1152 GB | Training, large models | $32.773 |

*me-south-1 on-demand pricing

### 7.2 Model Deployment Patterns

```mermaid
graph TB
    subgraph "GPU Serving Architecture"
        
        subgraph "Deployment Pattern A: Triton Multi-Model"
            TRITON[NVIDIA Triton Server<br/>Multi-model ensemble]
            
            subgraph "Loaded Models"
                M_TTS[TTS Model<br/>~4GB VRAM]
                M_STT[STT Model<br/>~2GB VRAM]
                M_VC[Voice Clone Model<br/>~6GB VRAM]
            end
            
            TRITON --> M_TTS
            TRITON --> M_STT
            TRITON --> M_VC
        end
        
        subgraph "Deployment Pattern B: Per-Model Pods"
            POD_TTS[TTS Pod<br/>Dedicated GPU]
            POD_STT[STT Pod<br/>Dedicated GPU]
            POD_VC[Voice Clone Pod<br/>Dedicated GPU]
        end
        
        subgraph "Deployment Pattern C: Mixed"
            MIXED_TRITON[Triton Pod<br/>TTS + STT]
            MIXED_DEDICATED[VC Pod<br/>Dedicated]
        end
        
        subgraph "Model Storage"
            S3_MODELS[S3: model-artifacts]
            PVC[Persistent Volume<br/>Local SSD cache]
        end
        
        S3_MODELS --> PVC
        PVC --> TRITON
        PVC --> POD_TTS
        PVC --> POD_STT
        PVC --> POD_VC
    end
    
    subgraph "Recommendation"
        REC["Start with Pattern B<br/>→ Migrate to Pattern C<br/>→ Consider Pattern A at scale"]
    end
```

### 7.3 GPU Memory Planning

| Model | Size | GPU Memory | Instance | Models per GPU | Notes |
|-------|------|------------|----------|----------------|-------|
| TTS (XTTS v2) | ~2GB | 4GB | g5.xlarge | 1 | With padding |
| STT (Whisper Large v3) | ~3GB | 6GB | g5.xlarge | 1 | With beam search |
| Voice Clone (RVC) | ~1GB | 3GB | g5.xlarge | 1 | Feature extraction |
| Arabic LLM (7B) | ~14GB | 20GB | g5.2xlarge | 1 | 4-bit quantized |
| Arabic LLM (70B) | ~40GB | 48GB | g5.12xlarge | 1 | 4-bit quantized |

### 7.4 Inference Batching Strategy

```mermaid
graph TB
    subgraph "Dynamic Batching"
        
        CLIENT1[Client Request 1<br/>"Hello"]
        CLIENT2[Client Request 2<br/>"World"]
        CLIENT3[Client Request 3<br/>"Test"]
        
        BATCHER[Dynamic Batcher<br/>Max batch: 8<br/>Timeout: 10ms]
        
        GPU_INFERENCE[GPU Inference<br/>Batch size: 3]
        
        RESPONSE1[Response 1]
        RESPONSE2[Response 2]
        RESPONSE3[Response 3]
        
        CLIENT1 --> BATCHER
        CLIENT2 --> BATCHER
        CLIENT3 --> BATCHER
        
        BATCHER -->|Batch: ["Hello", "World", "Test"]| GPU_INFERENCE
        
        GPU_INFERENCE --> RESPONSE1
        GPU_INFERENCE --> RESPONSE2
        GPU_INFERENCE --> RESPONSE3
    end
```

**Batching Configuration:**
- Max batch size: 8 for TTS, 16 for STT
- Timeout: 10ms (latency vs throughput trade-off)
- Priority: Real-time requests get priority over batch

### 7.5 Model Warm-up and Pre-loading

```mermaid
graph TB
    subgraph "Model Lifecycle"
        
        START[Pod Start]
        
        subgraph "Init Container"
            DOWNLOAD[Download Model<br/>from S3]
            VERIFY[Verify Checksum]
        end
        
        subgraph "Main Container"
            LOAD[Load Model to GPU<br/>~30-60s]
            WARM[Warm-up Inference<br/>Dummy forward pass]
            READY[Ready State<br/>/ready probe]
        end
        
        SERVE[Serve Requests]
        
        START --> DOWNLOAD
        DOWNLOAD --> VERIFY
        VERIFY --> LOAD
        LOAD --> WARM
        WARM --> READY
        READY --> SERVE
    end
```

**Warm-up Strategy:**
- Init container downloads model from S3 to local NVMe SSD
- Main container loads model to GPU memory
- Dummy inference pass warms up CUDA kernels
- Kubernetes readiness probe returns 200 only after warm-up
- Expected pod start time: 60-90 seconds

### 7.6 GPU Monitoring with DCGM

```mermaid
graph TB
    subgraph "GPU Monitoring Stack"
        
        DCGM[DCGM Exporter<br/>DaemonSet on GPU nodes]
        
        subgraph "Metrics Collected"
            M_UTIL[GPU Utilization<br/>dcgm_gpu_utilization]
            M_MEM[GPU Memory<br/>dcgm_fb_memory_used]
            M_TEMP[GPU Temperature<br/>dcgm_temperature]
            M_POWER[Power Draw<br/>dcgm_power_usage]
            M_CLOCK[Clock Speeds<br/>dcgm_clock_throttle_reasons]
        end
        
        PROM[Prometheus<br/>GPU metrics scraping]
        GRAFANA[Grafana<br/>GPU Dashboards]
        ALERT[AlertManager<br/>GPU alerts]
        
        DCGM --> M_UTIL
        DCGM --> M_MEM
        DCGM --> M_TEMP
        DCGM --> M_POWER
        DCGM --> M_CLOCK
        
        M_UTIL --> PROM
        M_MEM --> PROM
        M_TEMP --> PROM
        M_POWER --> PROM
        M_CLOCK --> PROM
        
        PROM --> GRAFANA
        PROM --> ALERT
    end
```

**Key GPU Alerts:**
- GPU utilization < 10% for 10 minutes (wasted capacity)
- GPU memory > 95% for 5 minutes (OOM risk)
- GPU temperature > 85°C (thermal throttling)
- GPU ECC errors > 0 (hardware degradation)

---

## 8. Message Queue & Event Architecture

### 8.1 SQS and SNS Architecture

```mermaid
graph TB
    subgraph "Messaging Architecture"
        
        subgraph "SQS Queues"
            Q_AUDIO_PROCESSING[audio-processing-queue<br/>Standard<br/>TTS/STT jobs]
            Q_TRAINING_QUEUE[training-queue<br/>Standard<br/>Voice cloning jobs]
            Q_WEBHOOK_DELIVERY[webhook-delivery-queue<br/>FIFO<br/>Ordered delivery]
            Q_NOTIFICATIONS[notifications-queue<br/>Standard<br/>Email/SMS]
            
            subgraph "Dead Letter Queues"
                DLQ_AUDIO[audio-processing-dlq<br/>Max receives: 3]
                DLQ_TRAINING[training-dlq<br/>Max receives: 3]
            end
        end
        
        subgraph "SNS Topics"
            TOPIC_AUDIO_EVENTS[audio-events-topic<br/>Fan-out]
            TOPIC_USER_EVENTS[user-events-topic<br/>Fan-out]
            TOPIC_SYSTEM_ALERTS[system-alerts-topic<br/>PagerDuty]
        end
        
        subgraph "EventBridge"
            EB_RULES[EventBridge Rules<br/>Pattern matching]
            EB_SCHEDULED[Scheduled Events<br/>Cron triggers]
        end
        
        subgraph "Consumers"
            C_AUDIO[Audio Workers<br/>EKS Pods]
            C_TRAINING[Training Workers<br/>GPU Nodes]
            C_WEBHOOK[Webhook Service<br/>Lambda/EKS]
            C_NOTIFICATION[Notification Service<br/>Lambda]
        end
        
        Q_AUDIO_PROCESSING -->|Trigger| C_AUDIO
        Q_TRAINING_QUEUE -->|Trigger| C_TRAINING
        Q_WEBHOOK_DELIVERY -->|Trigger| C_WEBHOOK
        Q_NOTIFICATIONS -->|Trigger| C_NOTIFICATION
        
        Q_AUDIO_PROCESSING -.->|After 3 failures| DLQ_AUDIO
        Q_TRAINING_QUEUE -.->|After 3 failures| DLQ_TRAINING
        
        TOPIC_AUDIO_EVENTS --> Q_AUDIO_PROCESSING
        TOPIC_USER_EVENTS --> Q_NOTIFICATIONS
        TOPIC_SYSTEM_ALERTS -->|HTTPS| PAGERDUTY[PagerDuty]
    end
```

### 8.2 Queue Configuration

| Queue | Type | Visibility Timeout | Max Message Size | Retention | DLQ |
|-------|------|-------------------|------------------|-----------|-----|
| audio-processing | Standard | 5 minutes | 256 KB | 4 days | Yes (3 retries) |
| training-jobs | Standard | 30 minutes | 256 KB | 14 days | Yes (3 retries) |
| webhook-delivery | FIFO | 2 minutes | 256 KB | 1 day | Yes (5 retries) |
| notifications | Standard | 1 minute | 256 KB | 1 day | No |
| export-jobs | Standard | 10 minutes | 256 KB | 7 days | Yes (3 retries) |

### 8.3 EventBridge Architecture

```mermaid
graph TB
    subgraph "EventBridge Event Bus"
        
        BUS[Custom Event Bus<br/>sawt-ai-events]
        
        subgraph "Event Sources"
            SRC_API[API Gateway<br/>API calls]
            SRC_EKS[EKS Services<br/>Domain events]
            SRC_S3[S3 Events<br/>Object created]
            SRC_SCHEDULE[Scheduled<br/>Cron rules]
        end
        
        subgraph "Event Rules"
            RULE_AUDIO[audio-created<br/>→ Start processing]
            RULE_TRAINING[training-completed<br/>→ Notify user]
            RULE_EXPORT[export-requested<br/>→ Queue job]
            RULE_CLEANUP[daily-cleanup<br/>→ Run maintenance]
        end
        
        subgraph "Targets"
            T_LAMBDA[Lambda Functions]
            T_SQS[SQS Queues]
            T_SNS[SNS Topics]
            T_API[API Destinations<br/>Webhooks]
            T_ECS[ECS Tasks]
        end
        
        SRC_API --> BUS
        SRC_EKS --> BUS
        SRC_S3 --> BUS
        SRC_SCHEDULE --> BUS
        
        BUS --> RULE_AUDIO
        BUS --> RULE_TRAINING
        BUS --> RULE_EXPORT
        BUS --> RULE_CLEANUP
        
        RULE_AUDIO --> T_LAMBDA
        RULE_TRAINING --> T_SNS
        RULE_EXPORT --> T_SQS
        RULE_CLEANUP --> T_ECS
    end
```

---

## 9. Observability Infrastructure

### 9.1 Observability Stack Architecture

```mermaid
graph TB
    subgraph "Observability Stack"
        
        subgraph "Metrics"
            PROM[Prometheus<br/>EKS-hosted<br/>Retention: 15d]
            AMP[Amazon Managed Prometheus<br/>Long-term storage<br/>Retention: 1y]
            DCGM[DCGM Exporter<br/>GPU metrics]
            NODE_EXPORTER[Node Exporter<br/>System metrics]
        end
        
        subgraph "Logs"
            FLUENT[Fluent Bit<br/>DaemonSet<br/>Node log collection]
            CW_LOGS[CloudWatch Logs<br/>Centralized logging]
            LOKI[Loki<br/>EKS-hosted<br/>Log aggregation]
        end
        
        subgraph "Traces"
            OTEL_COL[OpenTelemetry Collector<br/>Sidecar pattern]
            XRAY[AWS X-Ray<br/>Distributed tracing]
            JAEGER[Jaeger<br/>Self-hosted tracing]
        end
        
        subgraph "Visualization"
            GRAFANA[Grafana<br/>Dashboards & Alerts]
            AMG[Amazon Managed Grafana<br/>Managed dashboards]
        end
        
        subgraph "Alerting"
            ALERTMANAGER[AlertManager<br/>Route alerts]
            PAGERDUTY[PagerDuty<br/>On-call rotation]
            SLACK[Slack<br/>Team notifications]
            EMAIL[Email<br/>Stakeholder alerts]
        end
        
        PROM --> AMP
        PROM --> GRAFANA
        DCGM --> PROM
        NODE_EXPORTER --> PROM
        
        FLUENT --> CW_LOGS
        FLUENT --> LOKI
        LOKI --> GRAFANA
        
        OTEL_COL --> XRAY
        OTEL_COL --> JAEGER
        
        GRAFANA --> ALERTMANAGER
        ALERTMANAGER --> PAGERDUTY
        ALERTMANAGER --> SLACK
        ALERTMANAGER --> EMAIL
    end
```

### 9.2 OpenTelemetry Configuration

```mermaid
graph TB
    subgraph "OpenTelemetry Sidecar Pattern"
        
        subgraph "Application Pod"
            APP[Application Container<br/>Emits OTLP]
            OTEL[OTel Collector<br/>Sidecar Container]
        end
        
        subgraph "Processing Pipeline"
            RECEIVER[OTLP Receiver<br/>Port 4317/4318]
            PROCESSOR[Batch Processor<br/>1000 spans/batch]
            EXPORTER[X-Ray Exporter<br/>AWS credentials]
        end
        
        subgraph "AWS Backend"
            XRAY[AWS X-Ray<br/>Service Map]
            CLOUDWATCH[CloudWatch<br/>Metrics from traces]
        end
        
        APP -->|OTLP/gRPC| RECEIVER
        RECEIVER --> PROCESSOR
        PROCESSOR --> EXPORTER
        EXPORTER --> XRAY
        EXPORTER --> CLOUDWATCH
    end
```

### 9.3 Alerting Rules

| Alert | Condition | Severity | Route | Response Time |
|-------|-----------|----------|-------|---------------|
| HighErrorRate | Error rate > 5% for 5m | Critical | PagerDuty | 5 min |
| HighLatency | P99 latency > 2s for 10m | Warning | Slack | 15 min |
| GPUOOM | GPU memory > 95% | Critical | PagerDuty | 5 min |
| PodCrashLoop | Pod restarting > 3 times | Critical | PagerDuty | 5 min |
| DiskFull | Disk usage > 85% | Warning | Slack | 30 min |
| CertificateExpiry | Cert expires < 7 days | Warning | Email | 24 hours |
| HighCost | Daily spend > $500 | Info | Email | 24 hours |

---

## 10. CI/CD Infrastructure

### 10.1 CI/CD Architecture

```mermaid
graph TB
    subgraph "CI/CD Pipeline"
        
        subgraph "Source Control"
            GITHUB[GitHub<br/>sawt-ai/sawt-platform]
            
            subgraph "Branch Strategy"
                MAIN[main<br/>Production]
                STAGING[staging<br/>Staging]
                FEATURE[feature/*<br/>Development]
            end
        end
        
        subgraph "CI - GitHub Actions"
            GHA_BUILD[Build Job<br/>Build container images]
            GHA_TEST[Test Job<br/>Unit + Integration tests]
            GHA_SCAN[Security Scan<br/>Trivy + Snyk]
            GHA_PUSH[Push to ECR<br/>Tag with commit SHA]
        end
        
        subgraph "Container Registry"
            ECR_DEV[ECR Dev<br/>sawt-ai-dev]
            ECR_STAGING[ECR Staging<br/>sawt-ai-staging]
            ECR_PROD[ECR Production<br/>sawt-ai-prod]
        end
        
        subgraph "CD - GitOps"
            ARGOCD[ArgoCD<br/>EKS-hosted]
            
            subgraph "ArgoCD Apps"
                APP_DEV[Dev Application<br/>Auto-sync]
                APP_STAGING[Staging Application<br/>Auto-sync]
                APP_PROD[Production Application<br/>Manual sync]
            end
        end
        
        subgraph "GitOps Repository"
            GITOPS[GitOps Repo<br/>Helm charts + values]
            HELM[Helm Charts<br/>Application templates]
        end
        
        GITHUB --> GHA_BUILD
        GHA_BUILD --> GHA_TEST
        GHA_TEST --> GHA_SCAN
        GHA_SCAN --> GHA_PUSH
        
        GHA_PUSH --> ECR_DEV
        GHA_PUSH --> ECR_STAGING
        
        ECR_DEV --> ARGOCD
        ECR_STAGING --> ARGOCD
        
        ARGOCD --> APP_DEV
        ARGOCD --> APP_STAGING
        ARGOCD --> APP_PROD
        
        GITOPS --> HELM
        HELM --> ARGOCD
    end
```

### 10.2 Environment Promotion Flow

```mermaid
graph LR
    subgraph "Environment Promotion"
        DEV[Development<br/>Auto-deploy]
        STAGING[Staging<br/>Auto-deploy]
        PROD[Production<br/>Manual approval]
        
        DEV -->|PR merge to staging| STAGING
        STAGING -->|Manual promotion| PROD
    end
    
    subgraph "Promotion Gates"
        GATE1[Tests pass<br/>Security scan clean]
        GATE2[Staging soak<br/>24 hours minimum]
        GATE3[Manual approval<br/>Required reviewers]
    end
    
    DEV -.-> GATE1
    GATE1 -.-> STAGING
    STAGING -.-> GATE2
    GATE2 -.-> GATE3
    GATE3 -.-> PROD
```

### 10.3 Helm Chart Structure

```
helm-charts/
├── sawt-platform/
│   ├── Chart.yaml
│   ├── values.yaml
│   ├── values-dev.yaml
│   ├── values-staging.yaml
│   ├── values-prod.yaml
│   └── templates/
│       ├── _helpers.tpl
│       ├── deployment.yaml
│       ├── service.yaml
│       ├── ingress.yaml
│       ├── hpa.yaml
│       ├── pdb.yaml
│       └── serviceaccount.yaml
├── sawt-gpu/
│   └── ... (GPU-specific charts)
└── sawt-monitoring/
    └── ... (Observability charts)
```

---

## 11. Cost Estimation

### 11.1 Monthly Cost Breakdown (1000 Concurrent Users)

| Category | Service | Configuration | Monthly Cost |
|----------|---------|---------------|--------------|
| **Compute (CPU)** | EKS Control Plane | $0.10/hr | $73 |
| | Control Plane Nodes | c6i.xlarge x 3 | $420 |
| | Audio Service Nodes | c6i.2xlarge x 4 | $1,120 |
| | Agent Nodes | c6i.xlarge x 3 | $420 |
| **Compute (GPU)** | Inference Nodes | g5.xlarge x 2 | $1,450 |
| | Training Nodes | p4d.24xlarge x 0.5* | $11,800 |
| **Database** | Aurora PostgreSQL | 1x r6g.xlarge, 2x r6g.large | $850 |
| | DynamoDB | On-demand | $200 |
| | ElastiCache Redis | r6g.large x 3 | $600 |
| | OpenSearch | r6g.large x 2 | $350 |
| **Storage** | S3 | ~5TB | $115 |
| | EBS | ~500GB GP3 | $40 |
| | ECR | ~100GB storage + pulls | $50 |
| **Networking** | ALB | 1 ALB + LCU | $25 |
| | NAT Gateway | 3 NAT GW | $100 |
| | CloudFront | ~1TB transfer | $85 |
| | Data Transfer | ~500GB | $45 |
| **Messaging** | SQS | ~10M requests | $40 |
| | SNS | ~5M notifications | $25 |
| | EventBridge | ~1M events | $10 |
| **Observability** | CloudWatch | Logs + Metrics | $300 |
| | X-Ray | Traces | $50 |
| | Managed Prometheus/Grafana | AMP + AMG | $400 |
| **Security** | WAF | Web ACL + rules | $35 |
| | Secrets Manager | ~50 secrets | $20 |
| | KMS | Key operations | $15 |
| **Other** | Route 53 | Hosted zones + queries | $25 |
| | Backup | AWS Backup | $50 |
| **Total** | | | **~$18,600/month** |

*Training nodes: Assuming 12 hours/day average usage (scale-to-zero)

### 11.2 Cost Optimization Strategies

| Strategy | Implementation | Estimated Savings |
|----------|---------------|-------------------|
| Compute Savings Plans | 1-year commitment, 70% usage | $2,000/month |
| Spot Instances (non-GPU) | 50% of CPU workloads | $800/month |
| S3 Intelligent Tiering | Automatic tiering | $30/month |
| Reserved Instances (DB) | 1-year Aurora reserved | $200/month |
| GPU Scale-to-Zero | Karpenter + training schedules | $8,000/month |
| VPC Endpoints | Reduce NAT data processing | $200/month |
| CloudFront Caching | 80% cache hit ratio | $50/month |

**Optimized Monthly Cost: ~$7,300/month**

### 11.3 Cost Scaling Projection

| Concurrent Users | Monthly Cost | Key Scaling Factors |
|------------------|--------------|-------------------|
| 1,000 | $7,300 | Baseline |
| 5,000 | $18,000 | 3x CPU nodes, 2x GPU nodes, 2x DB |
| 10,000 | $32,000 | 5x CPU nodes, 4x GPU nodes, Aurora cluster |
| 50,000 | $120,000 | Multi-region, auto-scaling groups, CDN optimization |

---

## 12. Disaster Recovery

### 12.1 Multi-AZ High Availability

All production services are deployed across 3 Availability Zones (me-south-1a, me-south-1b, me-south-1c) for automatic failover.

| Service | Multi-AZ | Failover Type | RTO | RPO |
|---------|----------|---------------|-----|-----|
| EKS | Yes (3 AZs) | Automatic | < 2 min | 0 |
| Aurora PostgreSQL | Yes (3 AZs) | Automatic | < 1 min | 0 |
| ElastiCache Redis | Yes (3 AZs) | Automatic | < 1 min | < 1s |
| ALB | Yes (3 AZs) | Automatic | < 1 min | 0 |
| S3 | Yes (3+ AZs) | Automatic | 0 | 0 |
| DynamoDB | Yes (3 AZs) | Automatic | 0 | 0 |

### 12.2 Backup Strategy

| Data Category | Backup Method | Frequency | Retention | RPO Target |
|--------------|---------------|-----------|-----------|------------|
| Database (Transactional) | Aurora automated snapshots | Daily | 35 days | 24 hours |
| Database (Critical) | Aurora Backtrack | Continuous | 72 hours | 5 minutes |
| S3 Objects | Versioning + Cross-region replication | Real-time | 365 days | 0 |
| EBS Volumes | AWS Backup | Daily | 30 days | 24 hours |
| EKS State | Velero | Daily | 30 days | 24 hours |
| Terraform State | S3 versioning + replication | Every change | 90 days | 0 |

### 12.3 RPO/RTO Targets

| Data Category | RPO | RTO | Strategy |
|--------------|-----|-----|----------|
| User Sessions | 0 | < 5 min | Multi-AZ + Redis replication |
| Audio Files | 0 | < 1 min | S3 cross-region replication |
| Database | 5 min | < 15 min | Aurora Backtrack + Multi-AZ |
| Voice Models | 24 hours | < 1 hour | S3 versioning + automated restore |
| Configuration | 0 | < 30 min | GitOps + Terraform state |

### 12.4 Disaster Recovery Procedures

```mermaid
graph TB
    subgraph "DR Scenarios"
        
        subgraph "AZ Failure"
            AZ_FAIL[Single AZ Failure]
            AZ_RESPONSE[Automatic Response<br/>EKS reschedules pods<br/>Aurora fails over<br/>ALB routes traffic]
            AZ_RTO[RTO: < 2 minutes]
        end
        
        subgraph "Database Corruption"
            DB_CORRUPT[Data Corruption]
            DB_RESPONSE[Backtrack to point-in-time<br/>or Restore from snapshot]
            DB_RTO[RTO: 15-60 minutes]
        end
        
        subgraph "Region Failure (Future)"
            REGION_FAIL[Region Failure]
            REGION_RESPONSE[Failover to secondary region<br/>DNS switch to eu-west-1]
            REGION_RTO[RTO: 30 minutes]
        end
    end
    
    AZ_FAIL --> AZ_RESPONSE --> AZ_RTO
    DB_CORRUPT --> DB_RESPONSE --> DB_RTO
    REGION_FAIL --> REGION_RESPONSE --> REGION_RTO
```

### 12.5 Future Multi-Region Architecture

```mermaid
graph TB
    subgraph "Future: Multi-Region Active-Passive"
        
        subgraph "Primary: me-south-1 (Bahrain)"
            PRIMARY_VPC[VPC<br/>10.0.0.0/16]
            PRIMARY_EKS[EKS Cluster<br/>Active]
            PRIMARY_DB[Aurora Primary<br/>Read/Write]
            PRIMARY_S3[S3<br/>Primary bucket]
        end
        
        subgraph "Secondary: eu-west-1 (Ireland)"
            SECONDARY_VPC[VPC<br/>10.1.0.0/16]
            SECONDARY_EKS[EKS Cluster<br/>Standby<br/>Scaled to minimum]
            SECONDARY_DB[Aurora Replica<br/>Read-only]
            SECONDARY_S3[S3<br/>Replica bucket]
        end
        
        subgraph "Replication"
            DB_REP[Aurora Global DB<br/>Async replication]
            S3_REP[S3 CRR<br/>Cross-region replication]
        end
        
        PRIMARY_DB -.->|Replication| DB_REP -.-> SECONDARY_DB
        PRIMARY_S3 -.->|CRR| S3_REP -.-> SECONDARY_S3
        
        subgraph "Failover"
            R53[Route 53<br/>Health checks]
            R53 -->|Primary healthy| PRIMARY_VPC
            R53 -->|Primary failed| SECONDARY_VPC
        end
    end
```

---

## 13. Infrastructure as Code

### 13.1 Terraform Module Structure

```
terraform/
├── modules/
│   ├── vpc/
│   │   ├── main.tf
│   │   ├── variables.tf
│   │   ├── outputs.tf
│   │   └── README.md
│   ├── eks/
│   │   ├── main.tf
│   │   ├── variables.tf
│   │   ├── outputs.tf
│   │   └── node_groups.tf
│   ├── aurora/
│   ├── elasticache/
│   ├── s3/
│   ├── iam/
│   ├── alb/
│   └── gpu-operator/
├── environments/
│   ├── dev/
│   │   └── terragrunt.hcl
│   ├── staging/
│   │   └── terragrunt.hcl
│   └── prod/
│       └── terragrunt.hcl
└── _envcommon/
    ├── vpc.hcl
    ├── eks.hcl
    └── aurora.hcl
```

### 13.2 Terragrunt Configuration

```hcl
# environments/prod/terragrunt.hcl
include "root" {
  path = find_in_parent_folders()
}

include "envcommon" {
  path   = "${get_terragrunt_dir()}/../../_envcommon/eks.hcl"
  expose = true
}

locals {
  environment = "prod"
  region      = "me-south-1"
}

inputs = {
  cluster_name    = "sawt-ai-${local.environment}"
  cluster_version = "1.28"
  
  node_groups = {
    control_plane = {
      instance_types = ["c6i.xlarge"]
      min_size       = 3
      max_size       = 6
      desired_size   = 3
    }
    audio_services = {
      instance_types = ["c6i.2xlarge"]
      min_size       = 3
      max_size       = 10
      desired_size   = 4
    }
    gpu_inference = {
      instance_types = ["g5.xlarge"]
      min_size       = 2
      max_size       = 8
      desired_size   = 2
      taints = [{
        key    = "nvidia.com/gpu"
        value  = "true"
        effect = "NO_SCHEDULE"
      }]
    }
  }
}
```

### 13.3 State Management

```mermaid
graph TB
    subgraph "Terraform State Management"
        
        subgraph "State Storage"
            S3_BUCKET[S3 Bucket<br/>sawt-ai-terraform-state<br/>Versioning enabled]
            DDB[DynamoDB Table<br/>terraform-locks<br/>State locking]
        end
        
        subgraph "State Organization"
            STATE_DEV["dev/<br/>vpc.tfstate<br/>eks.tfstate<br/>aurora.tfstate"]
            STATE_STAGING["staging/<br/>vpc.tfstate<br/>eks.tfstate<br/>aurora.tfstate"]
            STATE_PROD["prod/<br/>vpc.tfstate<br/>eks.tfstate<br/>aurora.tfstate"]
        end
        
        subgraph "Access Control"
            IAM_ROLE_DEV[IAM Role<br/>TerraformDev]
            IAM_ROLE_STAGING[IAM Role<br/>TerraformStaging]
            IAM_ROLE_PROD[IAM Role<br/>TerraformProd<br/>+ MFA required]
        end
        
        S3_BUCKET --> STATE_DEV
        S3_BUCKET --> STATE_STAGING
        S3_BUCKET --> STATE_PROD
        
        IAM_ROLE_DEV --> STATE_DEV
        IAM_ROLE_STAGING --> STATE_STAGING
        IAM_ROLE_PROD --> STATE_PROD
        
        DDB -.->|Lock| STATE_DEV
        DDB -.->|Lock| STATE_STAGING
        DDB -.->|Lock| STATE_PROD
    end
```

### 13.4 Module Catalog

| Module | Description | Version | Dependencies |
|--------|-------------|---------|--------------|
| vpc | VPC with public/private subnets | 1.0.0 | None |
| eks | EKS cluster with managed node groups | 1.0.0 | vpc, iam |
| eks-addons | EKS addons (CNI, CSI, etc.) | 1.0.0 | eks |
| aurora | Aurora PostgreSQL cluster | 1.0.0 | vpc, kms |
| elasticache | Redis cluster | 1.0.0 | vpc |
| opensearch | OpenSearch domain | 1.0.0 | vpc, kms |
| s3 | S3 buckets with policies | 1.0.0 | kms |
| iam | IAM roles and policies | 1.0.0 | None |
| alb | Application Load Balancer | 1.0.0 | vpc |
| gpu-operator | NVIDIA GPU Operator | 1.0.0 | eks |
| karpenter | Karpenter node provisioner | 1.0.0 | eks |
| argocd | ArgoCD installation | 1.0.0 | eks |

---

## Appendix A: Cross-Reference to ADRs

| Decision | ADR Reference | Status |
|----------|--------------|--------|
| AWS as primary cloud provider | ADR-001 | Accepted |
| EKS for container orchestration | ADR-002 | Accepted |
| Terraform + Terragrunt for IaC | ADR-003 | Accepted |
| ArgoCD for GitOps | ADR-004 | Accepted |
| Aurora PostgreSQL for relational data | ADR-005 | Accepted |
| DynamoDB for session/cache data | ADR-006 | Accepted |
| S3 for object storage | ADR-007 | Accepted |
| g5 instances for GPU inference | ADR-008 | Accepted |
| p4d instances for training | ADR-009 | Accepted |
| CloudFront for content delivery | ADR-010 | Accepted |

---

## Appendix B: Network Ports and Protocols

| Port | Protocol | Service | Source | Destination |
|------|----------|---------|--------|-------------|
| 443 | TCP | HTTPS | Internet | ALB |
| 80 | TCP | HTTP | Internet | ALB (redirect) |
| 6443 | TCP | Kubernetes API | EKS | Control Plane |
| 10250 | TCP | kubelet | EKS nodes | EKS nodes |
| 443 | TCP | ECR | EKS nodes | ECR endpoint |
| 5432 | TCP | PostgreSQL | EKS pods | Aurora |
| 6379 | TCP | Redis | EKS pods | ElastiCache |
| 443 | TCP | S3 | EKS pods | S3 endpoint |

---

## Document Control

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 0.1 | 2024-01-15 | Platform Team | Initial draft |
| 0.2 | 2024-01-20 | Platform Team | Added GPU serving details |
| 1.0 | 2024-02-01 | Platform Team | Production-ready |

---

**Next Review Date:** 2024-05-01

**Document Owner:** Platform Engineering Team

**Stakeholders:** Engineering, Security, Finance, Operations
