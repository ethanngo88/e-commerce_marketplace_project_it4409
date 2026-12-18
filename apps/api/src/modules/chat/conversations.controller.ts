import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { ChatService, ChatViewer } from './chat.service';
import {
  ChatUnreadCountDto,
  ConversationDto,
  MarkConversationReadDto,
  MessageDto,
  MessageListQueryDto,
  MessagePageDto,
  SendMessageDto,
  StartConversationDto,
} from './dto/chat.dto';

export const conversationIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID cuộc trò chuyện phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

function customer(userId: string): ChatViewer {
  return { role: 'CUSTOMER', userId };
}

@ApiTags('Chat')
@ApiBearerAuth()
@Roles(Role.CUSTOMER)
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mở cuộc trò chuyện với cửa hàng (đã có thì trả lại cuộc cũ)',
  })
  @ApiResponse({ status: 200, type: ConversationDto })
  @ApiResponse({ status: 400, description: 'CANNOT_CHAT_OWN_STORE' })
  @ApiResponse({ status: 404, description: 'STORE_NOT_FOUND' })
  start(
    @CurrentUser('id') userId: string,
    @Body() dto: StartConversationDto,
  ): Promise<ConversationDto> {
    return this.chat.startConversation(userId, dto.storeId);
  }

  @Get()
  @ApiOperation({ summary: 'Các cuộc trò chuyện của khách, mới nhất trước' })
  @ApiResponse({ status: 200, type: [ConversationDto] })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: PageQueryDto,
  ): Promise<Paginated<ConversationDto>> {
    return this.chat.listConversations(customer(userId), query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Số tin nhắn chưa đọc của khách' })
  @ApiResponse({ status: 200, type: ChatUnreadCountDto })
  unreadCount(@CurrentUser('id') userId: string): Promise<ChatUnreadCountDto> {
    return this.chat.getUnreadCount(customer(userId));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Thông tin một cuộc trò chuyện' })
  @ApiResponse({ status: 200, type: ConversationDto })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  get(
    @CurrentUser('id') userId: string,
    @Param('id', conversationIdPipe) id: string,
  ): Promise<ConversationDto> {
    return this.chat.getConversation(customer(userId), id);
  }

  @Get(':id/messages')
  @ApiOperation({
    summary:
      'Tin nhắn của cuộc trò chuyện (before: xem tin cũ, after: polling)',
  })
  @ApiResponse({ status: 200, type: MessagePageDto })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  listMessages(
    @CurrentUser('id') userId: string,
    @Param('id', conversationIdPipe) id: string,
    @Query() query: MessageListQueryDto,
  ): Promise<MessagePageDto> {
    return this.chat.listMessages(customer(userId), id, query);
  }

  @Post(':id/messages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Gửi tin nhắn cho cửa hàng' })
  @ApiResponse({ status: 201, type: MessageDto })
  @ApiResponse({
    status: 400,
    description:
      'VALIDATION_ERROR, CHAT_ATTACHMENT_INVALID, CHAT_STORE_UNAVAILABLE',
  })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  send(
    @CurrentUser('id') userId: string,
    @Param('id', conversationIdPipe) id: string,
    @Body() dto: SendMessageDto,
  ): Promise<MessageDto> {
    return this.chat.sendMessage(customer(userId), id, dto);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu đã đọc tới tin mới nhất' })
  @ApiResponse({ status: 200, type: MarkConversationReadDto })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  markRead(
    @CurrentUser('id') userId: string,
    @Param('id', conversationIdPipe) id: string,
  ): Promise<MarkConversationReadDto> {
    return this.chat.markAsRead(customer(userId), id);
  }
}
